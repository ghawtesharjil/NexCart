from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Order, OrderItem, Product


def restore_order_stock(db: Session, order: Order) -> list[int]:
    items = (
        db.query(OrderItem)
        .filter(OrderItem.order_id == order.id)
        .order_by(OrderItem.product_id.asc(), OrderItem.id.asc())
        .all()
    )
    product_ids = sorted({item.product_id for item in items})
    products = {}

    for product_id in product_ids:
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
                ),
            )
        products[product_id] = product

    for item in items:
        products[item.product_id].stock += item.quantity

    return product_ids
