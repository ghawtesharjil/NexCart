import hashlib
import hmac
import json
import logging
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Order, RazorpayWebhookEvent
from app.schemas import (
    PaymentOrderResponse,
    PaymentVerificationRequest,
    PaymentVerificationResponse
)
from app.core.dependencies import get_current_customer
from app.core.payment_gateway import (
    get_razorpay_client,
    get_razorpay_key_id,
    get_razorpay_webhook_secret,
)
from app.core.payment_reconciliation import (
    PaymentReconciliationError,
    expected_amount_in_paise,
    record_captured_payment,
)


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/payments",
    tags=["Payments"]
)


def _webhook_signature_is_valid(
    body: bytes,
    signature: str | None,
    secret: str,
) -> bool:
    if (
        not signature
        or len(signature) != 64
        or any(character not in "0123456789abcdef" for character in signature)
    ):
        return False
    expected = hmac.new(
        secret.encode("utf-8"),
        body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


def _event_entity(payload: dict, key: str) -> dict | None:
    entity_wrapper = payload.get(key)
    if not isinstance(entity_wrapper, dict):
        return None
    entity = entity_wrapper.get("entity")
    return entity if isinstance(entity, dict) else None


@router.post("/webhooks/razorpay")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str | None = Header(
        default=None,
        alias="X-Razorpay-Signature",
    ),
    x_razorpay_event_id: str | None = Header(
        default=None,
        alias="X-Razorpay-Event-Id",
    ),
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    webhook_secret = get_razorpay_webhook_secret()
    if not _webhook_signature_is_valid(
        raw_body,
        x_razorpay_signature,
        webhook_secret,
    ):
        raise HTTPException(
            status_code=400,
            detail="Razorpay webhook signature verification failed",
        )
    if (
        not x_razorpay_event_id
        or not x_razorpay_event_id.strip()
        or len(x_razorpay_event_id) > 255
    ):
        raise HTTPException(
            status_code=400,
            detail="Razorpay event ID is missing or invalid",
        )

    try:
        event_data = json.loads(raw_body)
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise HTTPException(
            status_code=400,
            detail="Razorpay webhook body is not valid JSON",
        ) from None
    if not isinstance(event_data, dict):
        raise HTTPException(
            status_code=400,
            detail="Razorpay webhook body must be a JSON object",
        )
    event_type = event_data.get("event")
    payload = event_data.get("payload")
    if (
        not isinstance(event_type, str)
        or not event_type
        or len(event_type) > 80
        or not isinstance(payload, dict)
    ):
        raise HTTPException(
            status_code=400,
            detail="Razorpay webhook event is malformed",
        )

    payment_entity = _event_entity(payload, "payment")
    order_entity = _event_entity(payload, "order")
    provider_order_id = (
        (payment_entity or {}).get("order_id")
        or (order_entity or {}).get("id")
    )
    payment_id = (payment_entity or {}).get("id")
    if provider_order_id is not None and (
        not isinstance(provider_order_id, str)
        or len(provider_order_id) > 100
    ):
        raise HTTPException(
            status_code=400,
            detail="Razorpay order ID is invalid",
        )
    if payment_id is not None and (
        not isinstance(payment_id, str)
        or len(payment_id) > 100
    ):
        raise HTTPException(
            status_code=400,
            detail="Razorpay payment ID is invalid",
        )
    receipt = RazorpayWebhookEvent(
        event_id=x_razorpay_event_id,
        event_type=event_type,
        razorpay_order_id=provider_order_id,
        payment_id=payment_id,
    )

    try:
        dialect = db.get_bind().dialect.name
        if dialect == "postgresql":
            insert_statement = postgresql_insert(RazorpayWebhookEvent)
        elif dialect == "sqlite":
            insert_statement = sqlite_insert(RazorpayWebhookEvent)
        else:
            raise RuntimeError(
                "Razorpay webhook receipts require PostgreSQL or SQLite."
            )
        insert_result = db.execute(
            insert_statement.values(
                event_id=receipt.event_id,
                event_type=receipt.event_type,
                razorpay_order_id=receipt.razorpay_order_id,
                payment_id=receipt.payment_id,
            ).on_conflict_do_nothing()
        )
        if insert_result.rowcount == 0:
            if db.get(RazorpayWebhookEvent, x_razorpay_event_id) is not None:
                db.rollback()
                return {"status": "duplicate"}
            if (
                payment_id
                and event_type == "payment.captured"
                and db.query(RazorpayWebhookEvent)
                .filter(
                    RazorpayWebhookEvent.payment_id == str(payment_id),
                    RazorpayWebhookEvent.event_type == "payment.captured",
                )
                .first()
                is not None
            ):
                db.rollback()
                return {"status": "duplicate"}
            raise RuntimeError(
                "Razorpay webhook receipt conflicted with an unknown constraint."
            )
        receipt = db.get(RazorpayWebhookEvent, x_razorpay_event_id)
        if receipt is None:
            raise RuntimeError("Razorpay webhook receipt could not be loaded.")

        supported_events = {
            "payment.captured",
            "payment.failed",
            "order.paid",
        }
        if event_type not in supported_events:
            db.commit()
            return {"status": "recorded"}

        if not provider_order_id:
            raise HTTPException(
                status_code=400,
                detail="Razorpay order ID is missing from the event",
            )
        order = (
            db.query(Order)
            .filter(Order.razorpay_order_id == str(provider_order_id))
            .with_for_update()
            .populate_existing()
            .first()
        )
        if order is None:
            raise HTTPException(
                status_code=503,
                detail="Local order is not available for this Razorpay event",
            )

        payment_event = event_type in {"payment.captured", "payment.failed"}
        entity = payment_entity if payment_event else payment_entity or order_entity
        if entity is None:
            receipt.manual_review_required = True
            receipt.review_reason = "Razorpay event has no payment/order entity."
            db.commit()
            return {"status": "manual_review"}

        try:
            event_amount = int(entity.get("amount"))
        except (TypeError, ValueError):
            event_amount = -1
        event_currency = entity.get("currency")
        entity_order_id = (
            entity.get("order_id")
            if payment_entity is not None
            else entity.get("id")
        )
        if (
            str(entity_order_id) != order.razorpay_order_id
            or event_currency != "INR"
            or event_amount != expected_amount_in_paise(order)
        ):
            receipt.manual_review_required = True
            receipt.review_reason = (
                "Provider event order ID, amount, or currency does not "
                "match the local order."
            )
            logger.error(
                "Razorpay webhook requires manual review for order_id=%s "
                "event_id=%s: provider order/amount/currency mismatch",
                order.id,
                x_razorpay_event_id,
            )
            db.commit()
            return {"status": "manual_review"}

        if event_type == "payment.captured" or (
            event_type == "order.paid"
            and payment_entity is not None
            and payment_entity.get("status") == "captured"
        ):
            if entity.get("status") != "captured" or not payment_id:
                receipt.manual_review_required = True
                receipt.review_reason = (
                    "Captured event is missing captured status or payment ID."
                )
                db.commit()
                return {"status": "manual_review"}
            try:
                result = record_captured_payment(
                    db,
                    razorpay_order_id=str(provider_order_id),
                    payment_id=str(payment_id),
                    amount=event_amount,
                    currency=str(event_currency),
                )
            except PaymentReconciliationError as error:
                receipt.manual_review_required = True
                receipt.review_reason = str(error)[:2000]
                logger.error(
                    "Razorpay webhook requires manual review for order_id=%s "
                    "event_id=%s: %s",
                    order.id,
                    x_razorpay_event_id,
                    error,
                )
                db.commit()
                return {"status": "manual_review"}
            if result.manual_review_required:
                receipt.manual_review_required = True
                receipt.review_reason = (
                    "Payment was captured after local order expiry; "
                    "manual refund/review required."
                )
            db.commit()
            return {
                "status": (
                    "manual_review"
                    if result.manual_review_required
                    else "recorded"
                )
            }

        db.commit()
        return {
            "status": (
                "reconciliation_pending"
                if event_type == "order.paid"
                else "recorded"
            )
        }
    except Exception:
        db.rollback()
        raise


@router.post(
    "/orders/{order_id}",
    response_model=PaymentOrderResponse
)
def create_payment_order(
    order_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_customer)
):
    # Keep the order locked through provider-order creation so cancellation
    # cannot commit between the eligibility check and storing its provider ID.
    order = db.query(Order).filter(
        Order.id == order_id,
        Order.user_id == current_user.id
    ).with_for_update().populate_existing().first()

    if not order:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be paid"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=400,
            detail="This order is already paid"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be paid"
        )

    # Convert rupees to paise
    amount_in_paise = int(
        Decimal(str(order.total_amount)) * 100
    )

    if amount_in_paise <= 0:
        raise HTTPException(
            status_code=400,
            detail="Invalid order amount"
        )

    key_id = get_razorpay_key_id()

    # Reuse an existing Razorpay order if already created
    if order.razorpay_order_id:
        db.commit()
        return PaymentOrderResponse(
            order_id=order.id,
            razorpay_order_id=order.razorpay_order_id,
            razorpay_key_id=key_id,
            amount=amount_in_paise,
            currency="INR"
        )

    client = get_razorpay_client()

    # Create the provider order while holding the row lock. If cancellation
    # commits first, the rechecked status above rejects this operation.
    try:
        razorpay_order = client.order.create(
            data={
                "amount": amount_in_paise,
                "currency": "INR",
                "receipt": f"nexcart-{order.id}"
            }
        )

        order.razorpay_order_id = razorpay_order["id"]

        db.commit()
        db.refresh(order)

    except Exception:
        db.rollback()

        raise HTTPException(
            status_code=502,
            detail="Unable to create Razorpay order"
        )

    return PaymentOrderResponse(
        order_id=order.id,
        razorpay_order_id=order.razorpay_order_id,
        razorpay_key_id=key_id,
        amount=amount_in_paise,
        currency="INR"
    )


@router.post(
    "/verify",
    response_model=PaymentVerificationResponse
)
def verify_payment(
    payment_data: PaymentVerificationRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_customer)
):
    # 1. Locate the order before making provider calls; no lock is held during
    # signature verification or the network request.
    order = db.query(Order).filter(
        Order.razorpay_order_id
        == payment_data.razorpay_order_id,
        Order.user_id == current_user.id
    ).first()

    if not order:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be paid"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=400,
            detail="Order is already paid"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be paid"
        )

    order_id = order.id
    db.rollback()

    client = get_razorpay_client()

    # 2. Verify Razorpay signature
    try:
        client.utility.verify_payment_signature({
            "razorpay_order_id":
                payment_data.razorpay_order_id,

            "razorpay_payment_id":
                payment_data.razorpay_payment_id,

            "razorpay_signature":
                payment_data.razorpay_signature
        })

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Payment signature verification failed"
        )

    # 3. Fetch payment directly from Razorpay
    try:
        payment = client.payment.fetch(
            payment_data.razorpay_payment_id
        )

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch payment details from Razorpay"
        )

    # 4. Verify payment is linked to the correct Razorpay order
    if payment.get("order_id") != payment_data.razorpay_order_id:
        raise HTTPException(
            status_code=400,
            detail="Payment does not belong to this order"
        )

    if payment.get("currency") != "INR":
        raise HTTPException(
            status_code=400,
            detail="Payment currency mismatch"
        )

    # 5. Only captured payments are marked as paid
    if payment.get("status") != "captured":
        raise HTTPException(
            status_code=409,
            detail="Payment is verified but not captured yet"
        )

    # 6. Reacquire the order lock after external calls and recheck all mutable
    # local state before marking this payment as paid.
    order = db.query(Order).filter(
        Order.id == order_id,
        Order.user_id == current_user.id
    ).with_for_update().populate_existing().first()

    if not order or order.razorpay_order_id != payment_data.razorpay_order_id:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    if order.status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending orders can be paid"
        )

    if order.payment_status == "paid":
        raise HTTPException(
            status_code=400,
            detail="Order is already paid"
        )

    if order.payment_status != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only orders with pending payment status can be paid"
        )

    expected_amount = int(Decimal(str(order.total_amount)) * 100)

    if payment.get("amount") != expected_amount:
        raise HTTPException(
            status_code=400,
            detail="Payment amount does not match order amount"
        )

    try:
        record_captured_payment(
            db,
            razorpay_order_id=payment_data.razorpay_order_id,
            payment_id=payment_data.razorpay_payment_id,
            amount=payment.get("amount"),
            currency=payment.get("currency"),
        )
        db.commit()
        db.refresh(order)
    except PaymentReconciliationError as error:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=str(error),
        ) from error
    except Exception:
        db.rollback()
        raise

    return PaymentVerificationResponse(
        order_id=order.id,
        payment_status=order.payment_status,
        razorpay_payment_id=order.razorpay_payment_id,
        message="Payment verified and order updated successfully"
    )