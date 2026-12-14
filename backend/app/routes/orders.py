
from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.coupon_service import (
    release_coupon_reservation,
    validate_coupon_for_customer,
)
from app.core.customer_order_service import get_customer_orders
from app.database import get_db
from app.core.notification_service import create_notification
from app.models import (
    Cart,
    CartItem,
    CouponRedemption,
    Order,
    OrderItem,
    OrderStatusEvent,
    Product,
    User,
)
from app.core.dependencies import (
    get_current_customer,
    get_approved_vendor,
    get_current_admin
)
from app.core.product_eligibility import (
    is_approved_vendor,
    lock_product_vendors
)
from app.services.knowledge_sync import sync_product_knowledge
from app.schemas import (
    OrderCreate,
    OrderResponse,
    OrderStatusUpdate,
    OrderTrackingResponse,
    VendorOrderResponse
)


router = APIRouter(
    prefix="/orders",
    tags=["Orders"]
)

ORDER_STATUS_TRANSITIONS = {
    "pending": {"processing", "cancelled"},
    "processing": {"shipped", "cancelled"},
    "shipped": {"delivered", "cancelled"},
    "delivered": set(),
    "cancelled": set()
}
FULFILLMENT_STATUSES = {"processing", "shipped", "delivered"}


def _restore_order_stock(db: Session, order: Order) -> list[int]:
    items = sorted(order.items, key=lambda item: (item.product_id, item.id))
    products = {}

    for product_id in sorted({item.product_id for item in items}):
        product = (
            db.query(Product)
            .filter(Product.id == product_id)
            .with_for_update()
            .populate_existing()
            .first()
        )

        if product is None:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Cannot cancel this order because a required product "
                    "no longer exists"
                )
            )

        products[product_id] = product

    for item in items:
        products[item.product_id].stock += item.quantity

    return sorted(products)


# --------------------------------
# Customer: Create Order / Checkout
# --------------------------------

@router.post(
    "/",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED
)
def create_order(
    order_data: OrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
    background_tasks: BackgroundTasks = None,
):
    try:
        cart = (
            db.query(Cart)
            .filter(Cart.user_id == current_user.id)
            .with_for_update()
            .populate_existing()
            .first()
        )

        if cart is None:
            raise HTTPException(
                status_code=400,
                detail="Your cart is empty"
            )

        cart_items = (
            db.query(CartItem)
            .filter(CartItem.cart_id == cart.id)
            .order_by(CartItem.product_id.asc(), CartItem.id.asc())
            .with_for_update()
            .populate_existing()
            .all()
        )

        if not cart_items:
            raise HTTPException(
                status_code=400,
                detail="Your cart is empty"
            )

        quantities_by_product = {}
        for cart_item in cart_items:
            quantities_by_product[cart_item.product_id] = (
                quantities_by_product.get(cart_item.product_id, 0)
                + cart_item.quantity
            )

        products = {}
        for product_id in sorted(quantities_by_product):
            product = (
                db.query(Product)
                .filter(Product.id == product_id)
                .with_for_update()
                .populate_existing()
                .first()
            )

            if product is None:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product {product_id} not found"
                )

            products[product_id] = product

        vendors = lock_product_vendors(db, list(products.values()))
        for product in products.values():
            if not is_approved_vendor(vendors.get(product.vendor_id)):
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "A product in your cart is no longer available from "
                        "an approved vendor"
                    )
                )

        for product_id, product in products.items():
            if quantities_by_product[product_id] > product.stock:
                raise HTTPException(
                    status_code=400,
                    detail=f"Insufficient stock for {product.name}"
                )

        total_amount = Decimal("0.00")
        order_items_data = []

        for cart_item in cart_items:
            product = products[cart_item.product_id]
            unit_price = Decimal(str(product.price))
            line_total = unit_price * cart_item.quantity

            total_amount += line_total

            order_items_data.append({
                "product": product,
                "product_name": product.name,
                "product_id": product.id,
                "quantity": cart_item.quantity,
                "unit_price": unit_price,
                "line_total": line_total
            })

        coupon = None
        discount_amount = Decimal("0.00")
        if order_data.coupon_code:
            coupon, discount_amount = validate_coupon_for_customer(
                db,
                customer_id=current_user.id,
                code=order_data.coupon_code,
                subtotal=total_amount,
                lock=True,
            )

        new_order = Order(
            user_id=current_user.id,
            shipping_address=order_data.shipping_address,
            subtotal_amount=total_amount,
            discount_amount=discount_amount,
            coupon_code=coupon.code if coupon else None,
            total_amount=total_amount - discount_amount,
            status="pending",
            payment_status="pending"
        )

        db.add(new_order)
        db.flush()

        for item_data in order_items_data:
            order_item = OrderItem(
                order_id=new_order.id,
                product_id=item_data["product_id"],
                product_name=item_data["product_name"],
                quantity=item_data["quantity"],
                unit_price=item_data["unit_price"],
                line_total=item_data["line_total"]
            )

            db.add(order_item)

        for product_id, quantity in quantities_by_product.items():
            products[product_id].stock -= quantity

        for cart_item in cart_items:
            db.delete(cart_item)

        db.add(
            OrderStatusEvent(
                order_id=new_order.id,
                previous_status=None,
                new_status="pending",
            )
        )
        create_notification(
            db,
            user_id=current_user.id,
            category="order",
            title="Order placed",
            body=f"Your order #{new_order.id} has been placed.",
            order_id=new_order.id,
        )
        if coupon is not None:
            db.add(
                CouponRedemption(
                    coupon_id=coupon.id,
                    user_id=current_user.id,
                    order_id=new_order.id,
                    discount_amount=discount_amount,
                    status="reserved",
                )
            )

        db.commit()
        if background_tasks is not None:
            for product_id in sorted(quantities_by_product):
                background_tasks.add_task(sync_product_knowledge, product_id)
        db.refresh(new_order)

        return new_order

    except Exception:
        db.rollback()
        raise


# --------------------------------
# Customer: View Own Orders
# --------------------------------

@router.get(
    "/my",
    response_model=list[OrderResponse]
)
def get_my_orders(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):
    return get_customer_orders(db, current_user.id)


# --------------------------------
# Customer: View Own Order Details
# --------------------------------

@router.get(
    "/{order_id}",
    response_model=OrderResponse
)
def get_order_details(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):
    order = (
        db.query(Order)
        .filter(
            Order.id == order_id,
            Order.user_id == current_user.id
        )
        .first()
    )

    if order is None:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    return order


@router.get(
    "/{order_id}/tracking",
    response_model=OrderTrackingResponse,
)
def get_order_tracking(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    order = (
        db.query(Order)
        .filter(
            Order.id == order_id,
            Order.user_id == current_user.id,
        )
        .first()
    )
    if order is None:
        raise HTTPException(
            status_code=404,
            detail="Order not found",
        )
    return {
        "order_id": order.id,
        "current_status": order.status,
        "delivered_at": order.delivered_at,
        "events": (
            db.query(OrderStatusEvent)
            .filter(OrderStatusEvent.order_id == order.id)
            .order_by(OrderStatusEvent.created_at.asc(), OrderStatusEvent.id.asc())
            .all()
        ),
    }


# --------------------------------
# Customer: Cancel Own Order
# --------------------------------

@router.post(
    "/{order_id}/cancel",
    response_model=OrderResponse
)
def cancel_order(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
    background_tasks: BackgroundTasks = None,
):
    order = (
        db.query(Order)
        .filter(
            Order.id == order_id,
            Order.user_id == current_user.id
        )
        .with_for_update()
        .populate_existing()
        .first()
    )

    if order is None:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=409,
            detail="Paid orders cannot be cancelled"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be cancelled"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be cancelled"
        )

    if order.razorpay_order_id is not None:
        raise HTTPException(
            status_code=409,
            detail="Orders with a Razorpay order cannot be cancelled"
        )

    try:
        restored_product_ids = _restore_order_stock(db, order)
        release_coupon_reservation(db, order.id)
        previous_status = order.status
        order.status = "cancelled"
        db.add(
            OrderStatusEvent(
                order_id=order.id,
                previous_status=previous_status,
                new_status=order.status,
                actor_user_id=current_user.id,
            )
        )
        create_notification(
            db,
            user_id=order.user_id,
            category="order",
            title="Order status updated",
            body=f"Order #{order.id} is now cancelled.",
            order_id=order.id,
        )

        db.commit()
        if background_tasks is not None:
            for product_id in restored_product_ids:
                background_tasks.add_task(sync_product_knowledge, product_id)
        db.refresh(order)

        return order

    except Exception:
        db.rollback()
        raise


# --------------------------------
# Vendor: View Own Product Orders
# --------------------------------

@router.get(
    "/vendor/my",
    response_model=list[VendorOrderResponse]
)
def get_vendor_orders(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_approved_vendor)
):
    orders = (
        db.query(Order)
        .join(OrderItem, OrderItem.order_id == Order.id)
        .join(Product, Product.id == OrderItem.product_id)
        .filter(Product.vendor_id == current_user.id)
        .options(
            selectinload(Order.items),
            joinedload(Order.refund_operation),
        )
        .distinct()
        .order_by(Order.created_at.desc(), Order.id.desc())
        .all()
    )

    product_ids = {
        item.product_id
        for order in orders
        for item in order.items
    }
    products_by_id = {
        product.id: product
        for product in (
            db.query(Product)
            .filter(Product.id.in_(product_ids))
            .all()
            if product_ids
            else []
        )
    }

    results = []
    for order in orders:
        order_items_subtotal = sum(
            (item.line_total for item in order.items),
            Decimal("0.00"),
        )
        sale_is_recognized = (
            order.payment_status == "paid"
            and order.status != "cancelled"
            and (
                order.refund_operation is None
                or order.refund_operation.status != "processed"
            )
        )
        vendor_items = []

        for item in order.items:
            product = products_by_id.get(item.product_id)
            if product is None or product.vendor_id != current_user.id:
                continue

            sales_revenue = Decimal("0.00")
            if sale_is_recognized and order_items_subtotal > 0:
                sales_revenue = (
                    order.total_amount
                    * item.line_total
                    / order_items_subtotal
                ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            vendor_items.append({
                "product_id": item.product_id,
                "product_name": item.product_name,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "line_total": item.line_total,
                "units_sold": item.quantity if sale_is_recognized else 0,
                "delivered_quantity": (
                    item.quantity if order.status == "delivered" else 0
                ),
                "sales_revenue": sales_revenue,
            })

        results.append({
            "order_id": order.id,
            "created_at": order.created_at,
            "status": order.status,
            "items": vendor_items,
        })

    return results


# --------------------------------
# Admin: View All Orders
# --------------------------------

@router.get(
    "/admin/all",
    response_model=list[OrderResponse]
)
def get_all_orders(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    return (
        db.query(Order)
        .order_by(Order.created_at.desc())
        .all()
    )


# --------------------------------
# Admin: Update Order Status
# --------------------------------


@router.patch(
    "/admin/{order_id}/status",
    response_model=OrderResponse
)
def update_order_status(
    order_id: int,
    status_data: OrderStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    try:
        order = (
            db.query(Order)
            .filter(Order.id == order_id)
            .with_for_update()
            .populate_existing()
            .first()
        )

        if order is None:
            raise HTTPException(
                status_code=404,
                detail="Order not found"
            )

        if status_data.status not in ORDER_STATUS_TRANSITIONS.get(
            order.status,
            set()
        ):
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Order cannot transition from {order.status} "
                    f"to {status_data.status}"
                )
            )

        if status_data.status in FULFILLMENT_STATUSES:
            if order.payment_status != "paid":
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "Only orders with verified paid status can enter "
                        "fulfilment"
                    )
                )
        else:
            if order.payment_status == "paid":
                raise HTTPException(
                    status_code=409,
                    detail="Paid orders cannot be cancelled"
                )

            if order.razorpay_order_id is not None:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "Orders with a Razorpay payment order cannot be "
                        "cancelled through this workflow"
                    )
                )

        if status_data.status == "cancelled":
            _restore_order_stock(db, order)
            release_coupon_reservation(db, order.id)

        previous_status = order.status
        order.status = status_data.status
        if status_data.status == "delivered":
            order.delivered_at = datetime.now(timezone.utc)
        db.add(
            OrderStatusEvent(
                order_id=order.id,
                previous_status=previous_status,
                new_status=status_data.status,
                actor_user_id=current_user.id,
            )
        )
        create_notification(
            db,
            user_id=order.user_id,
            category="order",
            title="Order status updated",
            body=(
                f"Order #{order.id} is now "
                f"{status_data.status.replace('_', ' ')}."
            ),
            order_id=order.id,
        )

        db.commit()
        db.refresh(order)

        return order

    except Exception:
        db.rollback()
        raise

