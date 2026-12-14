from decimal import Decimal

from app.core.pricing import delivery_fee_for_subtotal
from app.models import Cart


def format_cart_response(cart: Cart) -> dict:
    items = []
    total_amount = Decimal("0.00")

    for item in cart.items:
        unit_price = Decimal(str(item.product.price))
        line_total = unit_price * item.quantity
        total_amount += line_total
        items.append(
            {
                "id": item.id,
                "product_id": item.product_id,
                "product_name": item.product.name,
                "quantity": item.quantity,
                "unit_price": unit_price,
                "line_total": line_total,
            }
        )

    delivery_fee = delivery_fee_for_subtotal(total_amount)

    return {
        "id": cart.id,
        "user_id": cart.user_id,
        "items": items,
        "total_amount": total_amount,
        "delivery_fee": delivery_fee,
        "estimated_total_amount": total_amount + delivery_fee,
    }
