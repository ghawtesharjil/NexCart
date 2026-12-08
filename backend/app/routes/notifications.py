from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_customer
from app.core.notification_service import unread_count
from app.database import get_db
from app.models import Notification, User
from app.schemas import NotificationListResponse, NotificationResponse

router = APIRouter(
    prefix="/notifications",
    tags=["Customer Notifications"],
)


@router.get(
    "/my",
    response_model=NotificationListResponse,
)
def list_my_notifications(
    limit: int = Query(default=20, ge=1, le=100),
    before_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    query = db.query(Notification).filter(
        Notification.user_id == customer.id
    )
    if before_id is not None:
        query = query.filter(Notification.id < before_id)
    rows = (
        query.order_by(Notification.id.desc())
        .limit(limit + 1)
        .all()
    )
    has_more = len(rows) > limit
    items = rows[:limit]
    return {
        "items": items,
        "unread_count": unread_count(db, customer.id),
        "next_cursor": items[-1].id if has_more and items else None,
    }


@router.patch(
    "/{notification_id}/read",
    response_model=NotificationResponse,
)
def mark_notification_read(
    notification_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    notification = (
        db.query(Notification)
        .filter(
            Notification.id == notification_id,
            Notification.user_id == customer.id,
        )
        .with_for_update()
        .first()
    )
    if notification is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )
    if notification.read_at is None:
        notification.read_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(notification)
    return notification


@router.post(
    "/read-all",
    status_code=status.HTTP_204_NO_CONTENT,
)
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    db.query(Notification).filter(
        Notification.user_id == customer.id,
        Notification.read_at.is_(None),
    ).update(
        {Notification.read_at: datetime.now(timezone.utc)},
        synchronize_session=False,
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
