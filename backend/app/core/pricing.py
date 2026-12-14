from decimal import Decimal, ROUND_HALF_UP

DELIVERY_FREE_THRESHOLD = Decimal("499.00")
STANDARD_DELIVERY_FEE = Decimal("49.00")
CENT = Decimal("0.01")


def delivery_fee_for_subtotal(subtotal: Decimal) -> Decimal:
    rounded_subtotal = Decimal(str(subtotal)).quantize(
        CENT,
        rounding=ROUND_HALF_UP,
    )
    if rounded_subtotal >= DELIVERY_FREE_THRESHOLD:
        return Decimal("0.00")
    return STANDARD_DELIVERY_FEE
