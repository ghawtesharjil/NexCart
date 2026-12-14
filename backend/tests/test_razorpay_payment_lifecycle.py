import asyncio
import hashlib
import hmac
import json
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from starlette.requests import Request
from razorpay.errors import ServerError

from app.core.payment_reconciliation import reconcile_stale_razorpay_orders
from app.database import Base
from app.models import (
    Coupon,
    CouponRedemption,
    Order,
    OrderItem,
    Product,
    RazorpayWebhookEvent,
    User,
)
from app.routes import payments as payment_routes


class RazorpayPaymentLifecycleTests(unittest.TestCase):
    def test_webhook_receipt_migration_adds_idempotency_and_review_indexes(self):
        migration_path = (
            Path(__file__).resolve().parents[1]
            / "migrations"
            / "2026_12_14_add_razorpay_webhook_events.sql"
        )
        migration = migration_path.read_text(encoding="utf-8")

        self.assertIn(
            "CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events",
            migration,
        )
        self.assertIn("event_id VARCHAR(255) PRIMARY KEY", migration)
        self.assertIn(
            "manual_review_required BOOLEAN NOT NULL DEFAULT FALSE",
            migration,
        )
        self.assertIn("uq_razorpay_webhook_events_capture_payment", migration)
        self.assertIn("event_type = 'payment.captured'", migration)
        self.assertIn("WHERE manual_review_required = TRUE", migration)

    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.customer = User(
            full_name="Payment lifecycle customer",
            email=f"{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role="customer",
            is_active=True,
        )
        self.product = Product(
            name="Lifecycle product",
            category="Test",
            price=Decimal("100.00"),
            stock=1,
        )
        self.session.add_all([self.customer, self.product])
        self.session.commit()
        self.session.refresh(self.customer)
        self.session.refresh(self.product)
        self.coupon = Coupon(
            code="SAVE10",
            discount_type="fixed",
            discount_value=Decimal("10.00"),
            minimum_subtotal=Decimal("0.00"),
            starts_at=datetime.now(timezone.utc) - timedelta(days=1),
            max_redemptions=5,
            per_customer_limit=2,
            is_active=True,
        )
        self.session.add(self.coupon)
        self.session.commit()
        self.session.refresh(self.coupon)

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_order(
        self,
        *,
        created_at: datetime | None = None,
        status_value: str = "pending",
        payment_status: str = "pending",
        stock_reserved: bool = True,
        with_coupon: bool = True,
    ) -> Order:
        order = Order(
            user_id=self.customer.id,
            shipping_address="1 Test Road",
            subtotal_amount=Decimal("100.00"),
            discount_amount=Decimal("10.00") if with_coupon else Decimal("0.00"),
            coupon_code=self.coupon.code if with_coupon else None,
            total_amount=Decimal("90.00") if with_coupon else Decimal("100.00"),
            status=status_value,
            payment_status=payment_status,
            razorpay_order_id=f"order_{uuid4().hex[:16]}",
            created_at=created_at or datetime.now(timezone.utc),
        )
        self.session.add(order)
        self.session.flush()
        self.session.add(
            OrderItem(
                order_id=order.id,
                product_id=self.product.id,
                product_name=self.product.name,
                quantity=1,
                unit_price=Decimal("100.00"),
                line_total=Decimal("100.00"),
            )
        )
        if with_coupon and payment_status == "pending":
            self.session.add(
                CouponRedemption(
                    coupon_id=self.coupon.id,
                    user_id=self.customer.id,
                    order_id=order.id,
                    discount_amount=Decimal("10.00"),
                    status="reserved",
                )
            )
        if not stock_reserved:
            self.product.stock += 1
        self.session.commit()
        self.session.refresh(order)
        return order

    @staticmethod
    def event_body(
        event_type: str,
        order_id: str,
        *,
        payment_id: str = "pay_test_capture",
        status: str = "captured",
        amount: int = 9000,
        currency: str = "INR",
    ) -> bytes:
        return json.dumps(
            {
                "event": event_type,
                "payload": {
                    "payment": {
                        "entity": {
                            "id": payment_id,
                            "order_id": order_id,
                            "status": status,
                            "amount": amount,
                            "currency": currency,
                        }
                    }
                },
            },
            separators=(",", ":"),
        ).encode("utf-8")

    def send_webhook(
        self,
        body: bytes,
        *,
        event_id: str = "evt_test_1",
        signature: str | None = None,
    ):
        secret = "unit_test_webhook_secret"
        if signature is None:
            signature = hmac.new(
                secret.encode("utf-8"),
                body,
                hashlib.sha256,
            ).hexdigest()

        delivered = False

        async def receive():
            nonlocal delivered
            if delivered:
                return {"type": "http.disconnect"}
            delivered = True
            return {
                "type": "http.request",
                "body": body,
                "more_body": False,
            }

        request = Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/payments/webhooks/razorpay",
                "headers": [],
                "query_string": b"",
                "server": ("testserver", 80),
                "client": ("testclient", 50000),
                "scheme": "http",
            },
            receive,
        )
        with patch.dict(
            "os.environ",
            {"RAZORPAY_WEBHOOK_SECRET": secret},
        ):
            return asyncio.run(
                payment_routes.razorpay_webhook(
                    request,
                    x_razorpay_signature=signature,
                    x_razorpay_event_id=event_id,
                    db=self.session,
                )
            )

    def test_invalid_webhook_signature_has_no_side_effects(self):
        order = self.add_order()
        body = self.event_body("payment.captured", order.razorpay_order_id)

        with self.assertRaises(HTTPException) as error:
            self.send_webhook(body, signature="invalid")

        self.assertEqual(error.exception.status_code, 400)
        self.session.refresh(order)
        self.assertEqual(order.payment_status, "pending")
        self.assertEqual(self.session.query(RazorpayWebhookEvent).count(), 0)

    def test_valid_capture_webhook_marks_paid_and_redeems_coupon(self):
        order = self.add_order()
        response = self.send_webhook(
            self.event_body("payment.captured", order.razorpay_order_id),
        )

        self.session.refresh(order)
        reservation = (
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
        )
        self.assertEqual(response["status"], "recorded")
        self.assertEqual(order.payment_status, "paid")
        self.assertEqual(order.razorpay_payment_id, "pay_test_capture")
        self.assertEqual(reservation.status, "redeemed")
        self.assertEqual(self.product.stock, 1)

    def test_mismatched_captured_payment_is_flagged_and_keeps_reservations(self):
        order = self.add_order()
        response = self.send_webhook(
            self.event_body(
                "payment.captured",
                order.razorpay_order_id,
                amount=8000,
            ),
            event_id="evt_amount_mismatch",
        )

        self.session.refresh(order)
        event = self.session.get(RazorpayWebhookEvent, "evt_amount_mismatch")
        reservation = (
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
        )
        self.assertEqual(response["status"], "manual_review")
        self.assertEqual(order.payment_status, "pending")
        self.assertTrue(event.manual_review_required)
        self.assertEqual(reservation.status, "reserved")
        self.assertEqual(self.product.stock, 1)

    def test_mismatched_webhook_currency_is_flagged_without_marking_paid(self):
        order = self.add_order()
        response = self.send_webhook(
            self.event_body(
                "payment.captured",
                order.razorpay_order_id,
                currency="USD",
            ),
            event_id="evt_currency_mismatch",
        )

        self.session.refresh(order)
        event = self.session.get(RazorpayWebhookEvent, "evt_currency_mismatch")
        self.assertEqual(response["status"], "manual_review")
        self.assertEqual(order.payment_status, "pending")
        self.assertTrue(event.manual_review_required)
        self.assertEqual(self.product.stock, 1)

    def test_webhook_for_unlinked_provider_order_is_retried(self):
        order = self.add_order()
        body = self.event_body("payment.captured", "order_not_linked")

        with self.assertRaises(HTTPException) as error:
            self.send_webhook(body, event_id="evt_unlinked_order")

        self.assertEqual(error.exception.status_code, 503)
        self.session.refresh(order)
        self.assertEqual(order.payment_status, "pending")
        self.assertIsNone(
            self.session.get(RazorpayWebhookEvent, "evt_unlinked_order")
        )

    def test_duplicate_capture_event_is_idempotent(self):
        order = self.add_order()
        body = self.event_body("payment.captured", order.razorpay_order_id)

        first = self.send_webhook(body, event_id="evt_duplicate")
        second = self.send_webhook(body, event_id="evt_duplicate")
        repeated_payment = self.send_webhook(body, event_id="evt_new_id")

        self.session.refresh(order)
        self.assertEqual(first["status"], "recorded")
        self.assertEqual(second["status"], "duplicate")
        self.assertEqual(repeated_payment["status"], "duplicate")
        self.assertEqual(self.session.query(RazorpayWebhookEvent).count(), 1)
        self.assertEqual(
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .count(),
            1,
        )
        self.assertEqual(self.product.stock, 1)

    def test_failure_then_capture_is_out_of_order_safe(self):
        order = self.add_order()
        failed = self.event_body(
            "payment.failed",
            order.razorpay_order_id,
            payment_id="pay_failed_attempt",
            status="failed",
        )

        self.send_webhook(failed, event_id="evt_failed")
        self.session.refresh(order)
        reservation = (
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
        )
        self.assertEqual(order.payment_status, "pending")
        self.assertEqual(reservation.status, "reserved")
        self.assertEqual(self.product.stock, 1)

        captured = self.event_body(
            "payment.captured",
            order.razorpay_order_id,
            payment_id="pay_successful_attempt",
        )
        self.send_webhook(captured, event_id="evt_captured")

        self.session.refresh(order)
        self.session.refresh(reservation)
        self.assertEqual(order.payment_status, "paid")
        self.assertEqual(reservation.status, "redeemed")
        self.assertEqual(self.product.stock, 1)

    def test_reconciliation_recovers_capture_missed_by_client_callback(self):
        order = self.add_order()
        order.updated_at = datetime.now(timezone.utc) - timedelta(hours=2)
        self.session.commit()
        client = Mock()
        client.order.fetch.return_value = {
            "id": order.razorpay_order_id,
            "status": "paid",
            "amount": 9000,
            "amount_paid": 9000,
            "currency": "INR",
        }
        client.order.payments.return_value = {
            "items": [
                {
                    "id": "pay_reconciled",
                    "order_id": order.razorpay_order_id,
                    "status": "captured",
                    "amount": 9000,
                    "currency": "INR",
                }
            ]
        }

        summary = reconcile_stale_razorpay_orders(
            self.session,
            razorpay_client=client,
            now=datetime.now(timezone.utc),
            ttl_minutes=60,
            batch_size=10,
        )

        self.session.refresh(order)
        reservation = (
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
        )
        self.assertEqual(summary.captured, 1)
        self.assertEqual(order.payment_status, "paid")
        self.assertEqual(order.razorpay_payment_id, "pay_reconciled")
        self.assertEqual(reservation.status, "redeemed")
        self.assertEqual(self.product.stock, 1)

    def test_failed_attempt_expires_stale_order_and_releases_once(self):
        order = self.add_order(
            created_at=datetime.now(timezone.utc) - timedelta(hours=2),
        )
        order.updated_at = datetime.now(timezone.utc) - timedelta(hours=2)
        self.session.commit()
        client = Mock()
        client.order.fetch.return_value = {
            "id": order.razorpay_order_id,
            "status": "attempted",
            "amount": 9000,
            "amount_paid": 0,
            "currency": "INR",
        }
        client.order.payments.return_value = {
            "items": [
                {
                    "id": "pay_failed",
                    "order_id": order.razorpay_order_id,
                    "status": "failed",
                    "amount": 9000,
                    "currency": "INR",
                }
            ]
        }

        first = reconcile_stale_razorpay_orders(
            self.session,
            razorpay_client=client,
            now=datetime.now(timezone.utc),
            ttl_minutes=60,
            batch_size=10,
        )
        self.session.refresh(order)
        self.session.refresh(self.product)
        self.assertEqual(first.expired, 1)
        self.assertEqual(order.status, "cancelled")
        self.assertEqual(order.payment_status, "expired")
        self.assertEqual(self.product.stock, 2)
        self.assertIsNone(
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .first()
        )

        second = reconcile_stale_razorpay_orders(
            self.session,
            razorpay_client=client,
            now=datetime.now(timezone.utc),
            ttl_minutes=60,
            batch_size=10,
        )
        self.session.refresh(self.product)
        self.assertEqual(second.expired, 0)
        self.assertEqual(self.product.stock, 2)

    def test_reconciliation_retains_reservations_for_authorized_payment(self):
        order = self.add_order()
        order.updated_at = datetime.now(timezone.utc) - timedelta(hours=2)
        self.session.commit()
        client = Mock()
        client.order.fetch.return_value = {
            "id": order.razorpay_order_id,
            "status": "attempted",
            "amount": 9000,
            "amount_paid": 0,
            "currency": "INR",
        }
        client.order.payments.return_value = {
            "items": [
                {
                    "id": "pay_authorized",
                    "order_id": order.razorpay_order_id,
                    "status": "authorized",
                    "amount": 9000,
                    "currency": "INR",
                }
            ]
        }

        summary = reconcile_stale_razorpay_orders(
            self.session,
            razorpay_client=client,
            now=datetime.now(timezone.utc),
            ttl_minutes=60,
            batch_size=10,
        )

        self.session.refresh(order)
        self.assertEqual(summary.skipped, 1)
        self.assertEqual(order.status, "pending")
        self.assertEqual(order.payment_status, "pending")
        self.assertEqual(
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
            .status,
            "reserved",
        )
        self.assertEqual(self.product.stock, 1)

    def test_reconciliation_expires_stale_order_with_no_payment_attempts(self):
        order = self.add_order()
        order.updated_at = datetime.now(timezone.utc) - timedelta(hours=2)
        self.session.commit()
        client = Mock()
        client.order.fetch.return_value = {
            "id": order.razorpay_order_id,
            "status": "created",
            "amount": 9000,
            "amount_paid": 0,
            "currency": "INR",
        }
        client.order.payments.return_value = {"items": [], "count": 0}

        summary = reconcile_stale_razorpay_orders(
            self.session,
            razorpay_client=client,
            now=datetime.now(timezone.utc),
            ttl_minutes=60,
            batch_size=10,
        )

        self.session.refresh(order)
        self.session.refresh(self.product)
        self.assertEqual(summary.expired, 1)
        self.assertEqual(order.payment_status, "expired")
        self.assertEqual(self.product.stock, 2)

    def test_provider_lookup_failure_keeps_stale_reservations(self):
        order = self.add_order()
        order.updated_at = datetime.now(timezone.utc) - timedelta(hours=2)
        self.session.commit()
        client = Mock()
        client.order.fetch.side_effect = ServerError("provider unavailable")

        summary = reconcile_stale_razorpay_orders(
            self.session,
            razorpay_client=client,
            now=datetime.now(timezone.utc),
            ttl_minutes=60,
            batch_size=10,
        )

        self.session.refresh(order)
        self.assertEqual(summary.provider_errors, 1)
        self.assertEqual(order.payment_status, "pending")
        self.assertEqual(self.product.stock, 1)
        self.assertEqual(
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
            .status,
            "reserved",
        )

    def test_late_capture_is_flagged_without_changing_released_stock(self):
        order = self.add_order(
            status_value="cancelled",
            payment_status="expired",
            stock_reserved=False,
            with_coupon=False,
        )
        response = self.send_webhook(
            self.event_body(
                "payment.captured",
                order.razorpay_order_id,
                payment_id="pay_late_capture",
                amount=10000,
            ),
            event_id="evt_late_capture",
        )

        self.session.refresh(order)
        event = self.session.get(RazorpayWebhookEvent, "evt_late_capture")
        self.session.refresh(self.product)
        self.assertEqual(response["status"], "manual_review")
        self.assertEqual(order.payment_status, "paid")
        self.assertEqual(order.status, "cancelled")
        self.assertTrue(event.manual_review_required)
        self.assertIn("manual refund/review", event.review_reason)
        self.assertEqual(self.product.stock, 2)


if __name__ == "__main__":
    unittest.main()
