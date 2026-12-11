from sqlalchemy.orm import Session, selectinload

from app.models import Order


def get_customer_orders(
    db: Session,
    customer_id: int,
    *,
    order_id: int | None = None,
    limit: int | None = None,
) -> list[Order]:
    query = (
        db.query(Order)
        .options(
            selectinload(Order.items),
            selectinload(Order.status_events),
        )
        .filter(Order.user_id == customer_id)
        .order_by(Order.created_at.desc(), Order.id.desc())
    )
    if order_id is not None:
        query = query.filter(Order.id == order_id)
    if limit is not None:
        query = query.limit(limit)
    return query.all()
