from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.notification_service import create_notification
from app.core.refund_service import (
    create_refund_operation,
    initiate_razorpay_refund,
    reconcile_refund_status,
)
from app.models import Order, PaymentRefund, ReturnRequest

RETURN_WINDOW = timedelta(days=7)


def _utc(value: datetime) -> datetime:
    return (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )


def _assert_order_eligible(order: Order) -> None:
    if order.payment_status != "paid" or order.status != "delivered":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Returns are available only for paid and delivered orders.",
        )
    if order.delivered_at is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "A delivery date is not available for this order, so its "
                "return window cannot be verified."
            ),
        )
    if datetime.now(timezone.utc) > _utc(order.delivered_at) + RETURN_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The 7-day return window has expired.",
        )


def _format_request(db: Session, request: ReturnRequest) -> dict:
    refund = (
        db.query(PaymentRefund)
        .filter(PaymentRefund.id == request.payment_refund_id)
        .first()
        if request.payment_refund_id is not None
        else None
    )
    return {
        "id": request.id,
        "order_id": request.order_id,
        "status": request.status,
        "reason": request.reason,
        "details": request.details,
        "rejection_reason": request.rejection_reason,
        "created_at": request.created_at,
        "updated_at": request.updated_at,
        "decided_at": request.decided_at,
        "payment_refund": refund,
    }


def create_customer_return_request(
    db: Session,
    *,
    customer_id: int,
    order_id: int,
    reason: str,
    details: str,
) -> dict:
    order = (
        db.query(Order)
        .filter(
            Order.id == order_id,
            Order.user_id == customer_id,
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )
    _assert_order_eligible(order)
    if (
        db.query(ReturnRequest.id)
        .filter(
            ReturnRequest.order_id == order.id,
            ReturnRequest.status != "rejected",
        )
        .first()
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active return request already exists for this order.",
        )
    if (
        db.query(PaymentRefund.id)
        .filter(PaymentRefund.order_id == order.id)
        .first()
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A refund operation already exists for this order.",
        )

    request = ReturnRequest(
        order_id=order.id,
        user_id=customer_id,
        reason=reason,
        details=details,
        status="pending",
    )
    db.add(request)
    try:
        db.flush()
        create_notification(
            db,
            user_id=customer_id,
            category="return",
            title="Return request received",
            body=f"Your return request for order #{order.id} is awaiting review.",
            order_id=order.id,
        )
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active return request already exists for this order.",
        ) from error
    db.refresh(request)
    return _format_request(db, request)


def list_customer_return_requests(
    db: Session,
    customer_id: int,
    *,
    order_id: int | None = None,
    limit: int | None = None,
) -> list[dict]:
    query = (
        db.query(ReturnRequest)
        .filter(ReturnRequest.user_id == customer_id)
        .order_by(ReturnRequest.created_at.desc(), ReturnRequest.id.desc())
    )
    if order_id is not None:
        query = query.filter(ReturnRequest.order_id == order_id)
    if limit is not None:
        query = query.limit(limit)
    requests = query.all()
    return [_format_request(db, request) for request in requests]


def list_admin_return_requests(db: Session) -> list[dict]:
    requests = (
        db.query(ReturnRequest)
        .order_by(ReturnRequest.created_at.desc(), ReturnRequest.id.desc())
        .all()
    )
    return [_format_request(db, request) for request in requests]


def _sync_refund_state(
    db: Session,
    request: ReturnRequest,
    refund: PaymentRefund,
) -> dict:
    previous_status = request.status
    request.payment_refund_id = refund.id
    if refund.status == "processed":
        request.status = "refunded"
    elif refund.status == "failed":
        request.status = "refund_failed"
    else:
        request.status = "refund_pending"
    if request.status != previous_status:
        create_notification(
            db,
            user_id=request.user_id,
            category="refund",
            title=(
                "Return refund completed"
                if request.status == "refunded"
                else "Return refund needs attention"
                if request.status == "refund_failed"
                else "Return refund is processing"
            ),
            body=(
                f"The refund for order #{request.order_id} is "
                f"{request.status.replace('_', ' ')}."
            ),
            order_id=request.order_id,
        )
    db.commit()
    db.refresh(request)
    return _format_request(db, request)


def sync_refund_to_return_request(
    db: Session,
    refund: PaymentRefund,
) -> dict | None:
    request = (
        db.query(ReturnRequest)
        .filter(
            ReturnRequest.order_id == refund.order_id,
            ReturnRequest.status != "rejected",
        )
        .with_for_update()
        .first()
    )
    if request is None:
        return None
    return _sync_refund_state(db, request, refund)


def decide_return_request(
    db: Session,
    *,
    request_id: int,
    admin_id: int,
    decision: str,
    rejection_reason: str | None,
) -> dict:
    request = (
        db.query(ReturnRequest)
        .filter(ReturnRequest.id == request_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Return request not found.",
        )
    if request.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This return request has already been decided.",
        )

    if decision == "reject":
        request.status = "rejected"
        request.rejection_reason = rejection_reason
        request.decided_by_admin_id = admin_id
        request.decided_at = datetime.now(timezone.utc)
        create_notification(
            db,
            user_id=request.user_id,
            category="return",
            title="Return request declined",
            body=(
                f"Your return request for order #{request.order_id} was declined. "
                "Review the request for details."
            ),
            order_id=request.order_id,
        )
        db.commit()
        db.refresh(request)
        return _format_request(db, request)

    order = (
        db.query(Order)
        .filter(Order.id == request.order_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The order is no longer available for a refund.",
        )
    _assert_order_eligible(order)
    request.status = "refund_pending"
    request.decided_by_admin_id = admin_id
    request.decided_at = datetime.now(timezone.utc)
    create_notification(
        db,
        user_id=request.user_id,
        category="return",
        title="Return request approved",
        body=(
            f"Your return request for order #{request.order_id} was approved. "
            "The full-order refund is being processed."
        ),
        order_id=request.order_id,
    )
    db.commit()
    db.refresh(request)

    refund = create_refund_operation(
        db,
        order_id=request.order_id,
        admin_user_id=admin_id,
    )
    refund = initiate_razorpay_refund(db, refund.id)
    return _sync_refund_state(db, request, refund)


def refresh_return_refund(
    db: Session,
    *,
    request_id: int,
    admin_id: int,
) -> dict:
    request = (
        db.query(ReturnRequest)
        .filter(ReturnRequest.id == request_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Return request not found.",
        )
    if request.status not in {"refund_pending", "refund_failed"}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This return request has no pending refund to refresh.",
        )
    refund = (
        db.query(PaymentRefund)
        .filter(PaymentRefund.order_id == request.order_id)
        .first()
    )
    if refund is None:
        refund = create_refund_operation(
            db,
            order_id=request.order_id,
            admin_user_id=admin_id,
        )
        refund = initiate_razorpay_refund(db, refund.id)
    else:
        refund = reconcile_refund_status(db, refund.id)
    return _sync_refund_state(db, request, refund)
