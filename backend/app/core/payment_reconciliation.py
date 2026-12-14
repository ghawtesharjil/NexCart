from __future__ import annotations

import logging
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy.orm import Session
from requests.exceptions import ConnectionError as RequestConnectionError
from requests.exceptions import Timeout as RequestTimeout
from razorpay.errors import BadRequestError, GatewayError, ServerError

from app.core.coupon_service import (
    redeem_coupon_for_order,
    release_coupon_reservation,
)
from app.core.notification_service import create_notification
from app.core.order_service import restore_order_stock
from app.models import Order, OrderStatusEvent


logger = logging.getLogger(__name__)

DEFAULT_UNPAID_ORDER_TTL_MINUTES = 60
DEFAULT_RECONCILIATION_BATCH_SIZE = 100


class PaymentReconciliationError(ValueError):
    pass


@dataclass(frozen=True)
class CapturedPaymentResult:
    order_id: int
    already_processed: bool = False
    manual_review_required: bool = False


@dataclass
class ReconciliationSummary:
    examined: int = 0
    captured: int = 0
    expired: int = 0
    skipped: int = 0
    provider_errors: int = 0
    released_product_ids: list[int] = field(default_factory=list)


def _positive_int_setting(name: str, default: int) -> int:
    raw_value = os.getenv(name, str(default)).strip()
    try:
        value = int(raw_value)
    except ValueError as error:
        raise ValueError(f"{name} must be a positive integer.") from error
    if value <= 0:
        raise ValueError(f"{name} must be a positive integer.")
    return value


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def expected_amount_in_paise(order: Order) -> int:
    return int(Decimal(str(order.total_amount)) * 100)


def record_captured_payment(
    db: Session,
    *,
    razorpay_order_id: str,
    payment_id: str,
    amount: int,
    currency: str,
) -> CapturedPaymentResult:
    order = (
        db.query(Order)
        .filter(Order.razorpay_order_id == razorpay_order_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if order is None:
        raise PaymentReconciliationError("Razorpay order is not linked locally.")
    if currency != "INR":
        raise PaymentReconciliationError("Captured payment currency is not INR.")
    if amount != expected_amount_in_paise(order):
        raise PaymentReconciliationError(
            "Captured payment amount does not match the local order."
        )
    if not payment_id:
        raise PaymentReconciliationError("Captured payment ID is missing.")

    prior_payment = (
        db.query(Order)
        .filter(
            Order.razorpay_payment_id == payment_id,
            Order.id != order.id,
        )
        .first()
    )
    if prior_payment is not None:
        raise PaymentReconciliationError(
            "Captured payment ID is already linked to another order."
        )

    if order.payment_status == "paid":
        if order.razorpay_payment_id != payment_id:
            raise PaymentReconciliationError(
                "A different payment is already recorded for this order."
            )
        return CapturedPaymentResult(
            order_id=order.id,
            already_processed=True,
        )

    if order.status == "pending" and order.payment_status == "pending":
        order.payment_status = "paid"
        order.razorpay_payment_id = payment_id
        redeem_coupon_for_order(db, order.id)
        return CapturedPaymentResult(order_id=order.id)

    if order.status == "cancelled" and order.payment_status == "expired":
        order.payment_status = "paid"
        order.razorpay_payment_id = payment_id
        logger.error(
            "Razorpay captured payment for locally expired order; "
            "manual refund/review required (order_id=%s, payment_id=%s)",
            order.id,
            payment_id,
        )
        return CapturedPaymentResult(
            order_id=order.id,
            manual_review_required=True,
        )

    raise PaymentReconciliationError(
        "Captured payment conflicts with the local order state."
    )


def expire_unpaid_order(
    db: Session,
    order_id: int,
    *,
    cutoff: datetime,
) -> list[int] | None:
    order = (
        db.query(Order)
        .filter(Order.id == order_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if (
        order is None
        or order.status != "pending"
        or order.payment_status != "pending"
        or not order.razorpay_order_id
        or _as_utc(order.updated_at) > _as_utc(cutoff)
    ):
        return None

    restored_product_ids = restore_order_stock(db, order)
    release_coupon_reservation(db, order.id)
    previous_status = order.status
    order.status = "cancelled"
    order.payment_status = "expired"
    db.add(
        OrderStatusEvent(
            order_id=order.id,
            previous_status=previous_status,
            new_status=order.status,
        )
    )
    create_notification(
        db,
        user_id=order.user_id,
        category="order",
        title="Unpaid order expired",
        body=f"Order #{order.id} expired because payment was not completed.",
        order_id=order.id,
    )
    return restored_product_ids


def _provider_amount_matches(
    provider_order: dict,
    *,
    expected_amount: int,
    provider_order_id: str,
) -> bool:
    try:
        amount = int(provider_order.get("amount"))
    except (TypeError, ValueError):
        return False
    return (
        provider_order.get("id") == provider_order_id
        and provider_order.get("currency") == "INR"
        and amount == expected_amount
    )


def reconcile_stale_razorpay_orders(
    db: Session,
    *,
    razorpay_client=None,
    now: datetime | None = None,
    ttl_minutes: int | None = None,
    batch_size: int | None = None,
) -> ReconciliationSummary:
    if ttl_minutes is None:
        ttl_minutes = _positive_int_setting(
            "RAZORPAY_UNPAID_ORDER_TTL_MINUTES",
            DEFAULT_UNPAID_ORDER_TTL_MINUTES,
        )
    if batch_size is None:
        batch_size = _positive_int_setting(
            "RAZORPAY_RECONCILIATION_BATCH_SIZE",
            DEFAULT_RECONCILIATION_BATCH_SIZE,
        )
    if ttl_minutes <= 0 or batch_size <= 0:
        raise ValueError("TTL and reconciliation batch size must be positive.")

    if razorpay_client is None:
        from app.core.payment_gateway import get_razorpay_client

        razorpay_client = get_razorpay_client()

    current_time = _as_utc(now or datetime.now(timezone.utc))
    cutoff = current_time - timedelta(minutes=ttl_minutes)
    candidates = (
        db.query(Order.id, Order.razorpay_order_id, Order.total_amount)
        .filter(
            Order.status == "pending",
            Order.payment_status == "pending",
            Order.razorpay_order_id.is_not(None),
            Order.updated_at <= cutoff,
        )
        .order_by(Order.created_at.asc(), Order.id.asc())
        .limit(batch_size)
        .all()
    )
    db.rollback()

    summary = ReconciliationSummary()
    for order_id, provider_order_id, total_amount in candidates:
        summary.examined += 1
        expected_amount = int(Decimal(str(total_amount)) * 100)
        try:
            provider_order = razorpay_client.order.fetch(provider_order_id)
            payments_response = razorpay_client.order.payments(
                provider_order_id,
                {"count": 100},
            )
        except (
            BadRequestError,
            GatewayError,
            ServerError,
            RequestConnectionError,
            RequestTimeout,
        ) as error:
            logger.warning(
                "Razorpay reconciliation could not verify order_id=%s "
                "(provider_order_id=%s, error_type=%s); reservations retained",
                order_id,
                provider_order_id,
                type(error).__name__,
            )
            summary.provider_errors += 1
            continue
        if not isinstance(provider_order, dict):
            raise PaymentReconciliationError(
                "Razorpay returned an invalid order response."
            )
        if not _provider_amount_matches(
            provider_order,
            expected_amount=expected_amount,
            provider_order_id=provider_order_id,
        ):
            raise PaymentReconciliationError(
                f"Razorpay order {provider_order_id} does not match "
                f"local order {order_id}; reservations were retained."
            )

        if not isinstance(payments_response, dict) or not isinstance(
            payments_response.get("items"),
            list,
        ):
            raise PaymentReconciliationError(
                "Razorpay returned an invalid order payments response."
            )

        payments = payments_response["items"]
        try:
            total_payments = int(
                payments_response.get("count", len(payments))
            )
        except (TypeError, ValueError) as error:
            raise PaymentReconciliationError(
                "Razorpay returned an invalid payment count."
            ) from error
        if (
            total_payments > len(payments)
            or len(payments) >= 100
            or payments_response.get("has_more") is True
        ):
            summary.skipped += 1
            continue
        for payment in payments:
            if not isinstance(payment, dict):
                raise PaymentReconciliationError(
                    "Razorpay returned an invalid payment record."
                )
            try:
                payment_amount = int(payment.get("amount"))
            except (TypeError, ValueError) as error:
                raise PaymentReconciliationError(
                    "Razorpay returned an invalid payment amount."
                ) from error
            if (
                not payment.get("id")
                or payment.get("order_id") != provider_order_id
                or payment.get("currency") != "INR"
                or payment_amount != expected_amount
            ):
                raise PaymentReconciliationError(
                    f"Razorpay payment for order {provider_order_id} "
                    "does not match the local order; reservations retained."
                )
        captured_payment = next(
            (
                payment
                for payment in payments
                if payment.get("status") == "captured"
            ),
            None,
        )
        if captured_payment is not None:
            if captured_payment.get("order_id") != provider_order_id:
                raise PaymentReconciliationError(
                    "Captured Razorpay payment belongs to a different order."
                )
            record_captured_payment(
                db,
                razorpay_order_id=provider_order_id,
                payment_id=str(captured_payment.get("id") or ""),
                amount=int(captured_payment.get("amount")),
                currency=str(captured_payment.get("currency") or ""),
            )
            db.commit()
            summary.captured += 1
            continue

        try:
            amount_paid = int(provider_order.get("amount_paid", 0))
        except (TypeError, ValueError) as error:
            raise PaymentReconciliationError(
                "Razorpay returned an invalid amount_paid value."
            ) from error
        if (
            provider_order.get("status") == "paid"
            or amount_paid > 0
            or any(
                isinstance(payment, dict)
                and payment.get("status")
                in {"authorized", "created", "pending", "refunded"}
                for payment in payments
            )
        ):
            summary.skipped += 1
            continue

        statuses = {
            payment.get("status")
            for payment in payments
            if isinstance(payment, dict)
        }
        provider_status = provider_order.get("status")
        if (
            provider_status not in {"created", "attempted", "expired", "cancelled"}
            or not statuses.issubset({"failed"})
        ):
            summary.skipped += 1
            continue

        restored_product_ids = expire_unpaid_order(
            db,
            order_id,
            cutoff=cutoff,
        )
        if restored_product_ids is None:
            db.rollback()
            summary.skipped += 1
            continue
        db.commit()
        summary.expired += 1
        summary.released_product_ids.extend(restored_product_ids)

    summary.released_product_ids = sorted(set(summary.released_product_ids))
    return summary
