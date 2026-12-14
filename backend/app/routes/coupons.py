from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.coupon_service import (
    calculate_coupon_discount,
    format_coupon,
    get_cart_subtotal,
    get_coupon,
)
from app.core.dependencies import get_current_admin, get_current_customer
from app.database import get_db
from app.core.pricing import delivery_fee_for_subtotal
from app.models import Coupon, User
from app.schemas import (
    CouponActiveUpdate,
    CouponCreate,
    CouponResponse,
    CouponUpdate,
    CouponValidationRequest,
    CouponValidationResponse,
)

router = APIRouter(tags=["Coupons"])


@router.post(
    "/coupons/validate",
    response_model=CouponValidationResponse,
)
def validate_coupon(
    payload: CouponValidationRequest,
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    subtotal = get_cart_subtotal(db, customer.id)
    if subtotal <= 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Add available products to your cart before applying a coupon.",
        )
    coupon = get_coupon(db, payload.code)
    discount = calculate_coupon_discount(
        db,
        customer_id=customer.id,
        coupon=coupon,
        subtotal=subtotal,
    )
    delivery_fee = delivery_fee_for_subtotal(subtotal)
    return {
        "code": coupon.code,
        "subtotal_amount": subtotal,
        "discount_amount": discount,
        "delivery_fee": delivery_fee,
        "total_amount": subtotal - discount + delivery_fee,
    }


@router.get(
    "/admin/coupons",
    response_model=list[CouponResponse],
)
def list_coupons(
    limit: int = Query(default=100, ge=1, le=100),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    coupons = (
        db.query(Coupon)
        .order_by(Coupon.created_at.desc(), Coupon.id.desc())
        .limit(limit)
        .all()
    )
    return [format_coupon(db, coupon) for coupon in coupons]


@router.post(
    "/admin/coupons",
    response_model=CouponResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_coupon(
    payload: CouponCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    coupon = Coupon(
        **payload.model_dump(),
        created_by_admin_id=admin.id,
    )
    db.add(coupon)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A coupon with this code already exists.",
        ) from error
    db.refresh(coupon)
    return format_coupon(db, coupon)


@router.put(
    "/admin/coupons/{coupon_id}",
    response_model=CouponResponse,
)
def update_coupon(
    payload: CouponUpdate,
    coupon_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    coupon = (
        db.query(Coupon)
        .filter(Coupon.id == coupon_id)
        .with_for_update()
        .first()
    )
    if coupon is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Coupon not found.",
        )
    for field, value in payload.model_dump().items():
        setattr(coupon, field, value)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A coupon with this code already exists.",
        ) from error
    db.refresh(coupon)
    return format_coupon(db, coupon)


@router.patch(
    "/admin/coupons/{coupon_id}/active",
    response_model=CouponResponse,
)
def update_coupon_active(
    payload: CouponActiveUpdate,
    coupon_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    coupon = (
        db.query(Coupon)
        .filter(Coupon.id == coupon_id)
        .with_for_update()
        .first()
    )
    if coupon is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Coupon not found.",
        )
    coupon.is_active = payload.is_active
    db.commit()
    db.refresh(coupon)
    return format_coupon(db, coupon)
