from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Notification


def create_notification(
    db: Session,
    *,
    user_id: int,
    category: str,
    title: str,
    body: str,
    order_id: int | None = None,
) -> Notification:
    notification = Notification(
        user_id=user_id,
        category=category,
        title=title,
        body=body,
        order_id=order_id,
    )
    db.add(notification)
    return notification


def unread_count(db: Session, user_id: int) -> int:
    return (
        db.query(func.count(Notification.id))
        .filter(
            Notification.user_id == user_id,
            Notification.read_at.is_(None),
        )
        .scalar()
        or 0
    )
