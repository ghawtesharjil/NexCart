
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.cart_service import format_cart_response
from app.core.dependencies import get_current_customer
from app.core.product_eligibility import (
    is_approved_vendor,
    lock_product_vendors,
    public_products_query
)
from app.database import get_db
from app.models import Cart, CartItem, Product, User
from app.schemas import (
    CartItemAdd,
    CartItemUpdate,
    CartResponse
)


router = APIRouter(
    prefix="/cart",
    tags=["Shopping Cart"]
)


# -----------------------------
# Helper: Get or Create Cart
# -----------------------------

def get_or_create_cart(
    db: Session,
    current_user: User
):
    cart = db.query(Cart).filter(
        Cart.user_id == current_user.id
    ).first()

    if cart is None:
        cart = Cart(user_id=current_user.id)

        db.add(cart)
        db.commit()
        db.refresh(cart)

    return cart


def lock_customer_cart(
    db: Session,
    current_user: User
):
    cart = get_or_create_cart(db, current_user)
    locked_cart = (
        db.query(Cart)
        .filter(
            Cart.id == cart.id,
            Cart.user_id == current_user.id
        )
        .with_for_update()
        .populate_existing()
        .first()
    )

    if locked_cart is None:
        raise HTTPException(
            status_code=409,
            detail="The cart changed while the request was processing. Refresh and try again."
        )

    return locked_cart


# -----------------------------
# 1. Get Customer Cart
# -----------------------------

@router.get(
    "",
    response_model=CartResponse,
)
@router.get(
    "/",
    response_model=CartResponse,
    include_in_schema=False,
)
def get_cart(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):

    cart = get_or_create_cart(db, current_user)

    return format_cart_response(cart)


# -----------------------------
# 2. Add Product to Cart
# -----------------------------

@router.post(
    "/items",
    response_model=CartResponse
)
def add_to_cart(
    item_data: CartItemAdd,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):

    product = (
        public_products_query(db)
        .filter(Product.id == item_data.product_id)
        .first()
    )

    if product is None:
        raise HTTPException(
            status_code=404,
            detail="Product not found or unavailable"
        )

    if product.stock <= 0:
        raise HTTPException(
            status_code=400,
            detail="Product is out of stock"
        )

    if item_data.quantity > product.stock:
        raise HTTPException(
            status_code=400,
            detail="Requested quantity exceeds available stock"
        )

    cart = lock_customer_cart(db, current_user)
    cart_items = (
        db.query(CartItem)
        .filter(
            CartItem.cart_id == cart.id,
            CartItem.product_id == item_data.product_id
        )
        .order_by(CartItem.product_id.asc(), CartItem.id.asc())
        .with_for_update()
        .populate_existing()
        .all()
    )
    product = (
        db.query(Product)
        .filter(Product.id == item_data.product_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if product is None:
        raise HTTPException(
            status_code=404,
            detail="Product not found or unavailable"
        )

    vendors = lock_product_vendors(db, [product])
    if not is_approved_vendor(vendors.get(product.vendor_id)):
        raise HTTPException(
            status_code=404,
            detail="Product not found or unavailable"
        )

    if product.stock <= 0:
        raise HTTPException(
            status_code=400,
            detail="Product is out of stock"
        )

    if item_data.quantity > product.stock:
        raise HTTPException(
            status_code=400,
            detail="Requested quantity exceeds available stock"
        )

    existing_quantity = sum(cart_item.quantity for cart_item in cart_items)
    new_quantity = existing_quantity + item_data.quantity

    if new_quantity > product.stock:
        raise HTTPException(
            status_code=400,
            detail="Requested quantity exceeds available stock"
        )

    if cart_items:
        canonical_item = cart_items[0]
        canonical_item.quantity = new_quantity
        for duplicate_item in cart_items[1:]:
            db.delete(duplicate_item)
    else:
        db.add(CartItem(
            cart_id=cart.id,
            product_id=product.id,
            quantity=item_data.quantity
        ))

    db.commit()
    db.refresh(cart)

    return format_cart_response(cart)


# -----------------------------
# 3. Update Cart Item Quantity
# -----------------------------

@router.put(
    "/items/{item_id}",
    response_model=CartResponse
)
def update_cart_item(
    item_id: int,
    item_data: CartItemUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):

    cart = lock_customer_cart(db, current_user)

    cart_item = (
        db.query(CartItem)
        .filter(
            CartItem.id == item_id,
            CartItem.cart_id == cart.id
        )
        .populate_existing()
        .first()
    )

    if cart_item is None:
        raise HTTPException(
            status_code=404,
            detail="Cart item not found"
        )

    cart_items = (
        db.query(CartItem)
        .filter(
            CartItem.cart_id == cart.id,
            CartItem.product_id == cart_item.product_id
        )
        .order_by(CartItem.product_id.asc(), CartItem.id.asc())
        .with_for_update()
        .populate_existing()
        .all()
    )

    if not cart_items:
        raise HTTPException(
            status_code=404,
            detail="Cart item not found"
        )

    product = (
        db.query(Product)
        .filter(Product.id == cart_item.product_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if product is None:
        raise HTTPException(
            status_code=404,
            detail="Product not found"
        )

    vendors = lock_product_vendors(db, [product])
    if not is_approved_vendor(vendors.get(product.vendor_id)):
        raise HTTPException(
            status_code=404,
            detail="Product not found or unavailable"
        )

    if item_data.quantity > product.stock:
        raise HTTPException(
            status_code=400,
            detail="Requested quantity exceeds available stock"
        )

    canonical_item = cart_items[0]
    canonical_item.quantity = item_data.quantity
    for duplicate_item in cart_items[1:]:
        db.delete(duplicate_item)

    db.commit()
    db.refresh(cart)

    return format_cart_response(cart)


# -----------------------------
# 4. Remove Product from Cart
# -----------------------------

@router.delete(
    "/items/{item_id}",
    response_model=CartResponse
)
def remove_cart_item(
    item_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):

    cart = lock_customer_cart(db, current_user)

    cart_item = (
        db.query(CartItem)
        .filter(
            CartItem.id == item_id,
            CartItem.cart_id == cart.id
        )
        .with_for_update()
        .populate_existing()
        .first()
    )

    if cart_item is None:
        raise HTTPException(
            status_code=404,
            detail="Cart item not found"
        )

    db.delete(cart_item)

    db.commit()
    db.refresh(cart)

    return format_cart_response(cart)


# -----------------------------
# 5. Clear Complete Cart
# -----------------------------

@router.delete(
    "/",
    response_model=CartResponse
)
def clear_cart(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer)
):

    cart = lock_customer_cart(db, current_user)

    cart_items = (
        db.query(CartItem)
        .filter(CartItem.cart_id == cart.id)
        .order_by(CartItem.product_id.asc(), CartItem.id.asc())
        .with_for_update()
        .populate_existing()
        .all()
    )
    for cart_item in cart_items:
        db.delete(cart_item)

    db.commit()
    db.refresh(cart)

    return format_cart_response(cart)
