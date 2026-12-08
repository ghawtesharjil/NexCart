
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.core.dependencies import get_current_admin, get_current_customer
from app.models import Order, PaymentRefund, PaymentRefundAudit, User
from app.schemas import (
    AdminPaymentRefundResponse,
    OrderRefundResponse,
)
from app.core.refund_service import (
    create_refund_operation,
    initiate_razorpay_refund,
    reconcile_refund_status,
    get_refund_details,
)
from app.core.return_service import sync_refund_to_return_request

router = APIRouter(prefix="/payments", tags=["Refunds"])


@router.post(
    "/admin/refunds/{order_id}",
    response_model=AdminPaymentRefundResponse,
)
def admin_create_refund(
    order_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    refund = create_refund_operation(
        db=db,
        order_id=order_id,
        admin_user_id=admin.id,
    )

    return initiate_razorpay_refund(
        db=db,
        refund_id=refund.id,
    )


@router.get(
    "/admin/refunds/{refund_id}",
    response_model=AdminPaymentRefundResponse,
)
def admin_get_refund(
    refund_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    refund = get_refund_details(
        db=db,
        refund_id=refund_id,
    )

    return refund


@router.post(
    "/admin/refunds/{refund_id}/refresh",
    response_model=AdminPaymentRefundResponse,
)
def admin_refresh_refund(
    refund_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    refund = reconcile_refund_status(
        db=db,
        refund_id=refund_id,
    )
    sync_refund_to_return_request(db, refund)
    return refund


@router.get(
    "/refunds/my",
    response_model=list[OrderRefundResponse],
)
def customer_get_my_refunds(
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    refunds = (
        db.query(PaymentRefund)
        .join(Order)
        .filter(Order.user_id == customer.id)
        .order_by(PaymentRefund.created_at.desc())
        .all()
    )

    return refunds
