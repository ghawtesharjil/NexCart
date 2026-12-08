from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Order
from app.core.coupon_service import redeem_coupon_for_order
from app.schemas import (
    PaymentOrderResponse,
    PaymentVerificationRequest,
    PaymentVerificationResponse
)
from app.core.dependencies import get_current_customer
from app.core.payment_gateway import (
    get_razorpay_client,
    get_razorpay_key_id
)


router = APIRouter(
    prefix="/payments",
    tags=["Payments"]
)


@router.post(
    "/orders/{order_id}",
    response_model=PaymentOrderResponse
)
def create_payment_order(
    order_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_customer)
):
    # Keep the order locked through provider-order creation so cancellation
    # cannot commit between the eligibility check and storing its provider ID.
    order = db.query(Order).filter(
        Order.id == order_id,
        Order.user_id == current_user.id
    ).with_for_update().populate_existing().first()

    if not order:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be paid"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=400,
            detail="This order is already paid"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be paid"
        )

    # Convert rupees to paise
    amount_in_paise = int(
        Decimal(str(order.total_amount)) * 100
    )

    if amount_in_paise <= 0:
        raise HTTPException(
            status_code=400,
            detail="Invalid order amount"
        )

    key_id = get_razorpay_key_id()

    # Reuse an existing Razorpay order if already created
    if order.razorpay_order_id:
        db.commit()
        return PaymentOrderResponse(
            order_id=order.id,
            razorpay_order_id=order.razorpay_order_id,
            razorpay_key_id=key_id,
            amount=amount_in_paise,
            currency="INR"
        )

    client = get_razorpay_client()

    # Create the provider order while holding the row lock. If cancellation
    # commits first, the rechecked status above rejects this operation.
    try:
        razorpay_order = client.order.create(
            data={
                "amount": amount_in_paise,
                "currency": "INR",
                "receipt": f"nexcart-{order.id}"
            }
        )

        order.razorpay_order_id = razorpay_order["id"]

        db.commit()
        db.refresh(order)

    except Exception:
        db.rollback()

        raise HTTPException(
            status_code=502,
            detail="Unable to create Razorpay order"
        )

    return PaymentOrderResponse(
        order_id=order.id,
        razorpay_order_id=order.razorpay_order_id,
        razorpay_key_id=key_id,
        amount=amount_in_paise,
        currency="INR"
    )


@router.post(
    "/verify",
    response_model=PaymentVerificationResponse
)
def verify_payment(
    payment_data: PaymentVerificationRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_customer)
):
    # 1. Locate the order before making provider calls; no lock is held during
    # signature verification or the network request.
    order = db.query(Order).filter(
        Order.razorpay_order_id
        == payment_data.razorpay_order_id,
        Order.user_id == current_user.id
    ).first()

    if not order:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be paid"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=400,
            detail="Order is already paid"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be paid"
        )

    order_id = order.id
    db.rollback()

    client = get_razorpay_client()

    # 2. Verify Razorpay signature
    try:
        client.utility.verify_payment_signature({
            "razorpay_order_id":
                payment_data.razorpay_order_id,

            "razorpay_payment_id":
                payment_data.razorpay_payment_id,

            "razorpay_signature":
                payment_data.razorpay_signature
        })

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Payment signature verification failed"
        )

    # 3. Fetch payment directly from Razorpay
    try:
        payment = client.payment.fetch(
            payment_data.razorpay_payment_id
        )

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch payment details from Razorpay"
        )

    # 4. Verify payment is linked to the correct Razorpay order
    if payment.get("order_id") != payment_data.razorpay_order_id:
        raise HTTPException(
            status_code=400,
            detail="Payment does not belong to this order"
        )

    if payment.get("currency") != "INR":
        raise HTTPException(
            status_code=400,
            detail="Payment currency mismatch"
        )

    # 5. Only captured payments are marked as paid
    if payment.get("status") != "captured":
        raise HTTPException(
            status_code=409,
            detail="Payment is verified but not captured yet"
        )

    # 6. Reacquire the order lock after external calls and recheck all mutable
    # local state before marking this payment as paid.
    order = db.query(Order).filter(
        Order.id == order_id,
        Order.user_id == current_user.id
    ).with_for_update().populate_existing().first()

    if not order or order.razorpay_order_id != payment_data.razorpay_order_id:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be paid"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=400,
            detail="Order is already paid"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be paid"
        )

    expected_amount = int(
        Decimal(str(order.total_amount)) * 100
    )

    if payment.get("amount") != expected_amount:
        raise HTTPException(
            status_code=400,
            detail="Payment amount does not match order amount"
        )

    order.payment_status = "paid"
    order.razorpay_payment_id = (
        payment_data.razorpay_payment_id
    )
    redeem_coupon_for_order(db, order.id)

    try:
        db.commit()
        db.refresh(order)
    except Exception:
        db.rollback()
        raise

    return PaymentVerificationResponse(
        order_id=order.id,
        payment_status=order.payment_status,
        razorpay_payment_id=order.razorpay_payment_id,
        message="Payment verified and order updated successfully"
    )