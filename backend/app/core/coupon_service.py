from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Cart, CartItem, Coupon, CouponRedemption, Product

CENT = Decimal("0.01")


def _utc(value: datetime) -> datetime:
    return (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )


def get_cart_subtotal(db: Session, customer_id: int) -> Decimal:
    rows = (
        db.query(Product.price, CartItem.quantity)
        .join(CartItem, CartItem.product_id == Product.id)
        .join(Cart, Cart.id == CartItem.cart_id)
        .filter(Cart.user_id == customer_id)
        .all()
    )
    subtotal = sum(
        (Decimal(str(price)) * quantity for price, quantity in rows),
        Decimal("0.00"),
    )
    return subtotal.quantize(CENT, rounding=ROUND_HALF_UP)


def get_coupon(
    db: Session,
    code: str,
    *,
    lock: bool = False,
) -> Coupon:
    query = db.query(Coupon).filter(func.lower(Coupon.code) == code.strip().lower())
    if lock:
        query = query.with_for_update().populate_existing()
    coupon = query.first()
    if coupon is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="This coupon code is not valid.",
        )
    return coupon


def calculate_coupon_discount(
    db: Session,
    *,
    customer_id: int,
    coupon: Coupon,
    subtotal: Decimal,
) -> Decimal:
    now = datetime.now(timezone.utc)
    if not coupon.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This coupon is not active.",
        )
    if _utc(coupon.starts_at) > now:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This coupon is not active yet.",
        )
    if coupon.expires_at is not None and _utc(coupon.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This coupon has expired.",
        )
    if subtotal < Decimal(str(coupon.minimum_subtotal)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Your cart does not meet this coupon's minimum subtotal.",
        )

    redemption_query = db.query(CouponRedemption).filter(
        CouponRedemption.coupon_id == coupon.id,
        CouponRedemption.status.in_(("reserved", "redeemed")),
    )
    if (
        coupon.max_redemptions is not None
        and redemption_query.count() >= coupon.max_redemptions
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This coupon has reached its redemption limit.",
        )

    customer_uses = redemption_query.filter(
        CouponRedemption.user_id == customer_id
    ).count()
    if customer_uses >= coupon.per_customer_limit:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already used this coupon the maximum number of times.",
        )

    if coupon.discount_type == "percentage":
        discount = (
            subtotal * Decimal(str(coupon.discount_value)) / Decimal("100")
        ).quantize(CENT, rounding=ROUND_HALF_UP)
    else:
        discount = min(Decimal(str(coupon.discount_value)), subtotal)

    if discount >= subtotal:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Coupons cannot make an order free; a positive payment is required.",
        )
    return discount.quantize(CENT, rounding=ROUND_HALF_UP)


def release_coupon_reservation(db: Session, order_id: int) -> None:
    reservation = (
        db.query(CouponRedemption)
        .filter(
            CouponRedemption.order_id == order_id,
            CouponRedemption.status == "reserved",
        )
        .with_for_update()
        .first()
    )
    if reservation is not None:
        db.delete(reservation)


def redeem_coupon_for_order(db: Session, order_id: int) -> None:
    reservation = (
        db.query(CouponRedemption)
        .filter(CouponRedemption.order_id == order_id)
        .with_for_update()
        .first()
    )
    if reservation is not None and reservation.status == "reserved":
        reservation.status = "redeemed"


def validate_coupon_for_customer(
    db: Session,
    *,
    customer_id: int,
    code: str,
    subtotal: Decimal,
    lock: bool = False,
) -> tuple[Coupon, Decimal]:
    coupon = get_coupon(db, code, lock=lock)
    discount = calculate_coupon_discount(
        db,
        customer_id=customer_id,
        coupon=coupon,
        subtotal=subtotal,
    )
    return coupon, discount


def format_coupon(db: Session, coupon: Coupon) -> dict:
    redemption_count = (
        db.query(func.count(CouponRedemption.id))
        .filter(
            CouponRedemption.coupon_id == coupon.id,
            CouponRedemption.status == "redeemed",
        )
        .scalar()
        or 0
    )
    reservation_count = (
        db.query(func.count(CouponRedemption.id))
        .filter(
            CouponRedemption.coupon_id == coupon.id,
            CouponRedemption.status == "reserved",
        )
        .scalar()
        or 0
    )
    return {
        "id": coupon.id,
        "code": coupon.code,
        "discount_type": coupon.discount_type,
        "discount_value": coupon.discount_value,
        "minimum_subtotal": coupon.minimum_subtotal,
        "starts_at": coupon.starts_at,
        "expires_at": coupon.expires_at,
        "max_redemptions": coupon.max_redemptions,
        "per_customer_limit": coupon.per_customer_limit,
        "is_active": coupon.is_active,
        "redemption_count": redemption_count,
        "reservation_count": reservation_count,
        "created_at": coupon.created_at,
        "updated_at": coupon.updated_at,
    }
