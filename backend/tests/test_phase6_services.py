from datetime import datetime, timedelta, timezone
from decimal import Decimal
import unittest
from uuid import uuid4
from unittest.mock import Mock, patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import coupon_service, review_service, return_service
from app.core.notification_service import unread_count
from app.database import Base
from app.core.pricing import delivery_fee_for_subtotal
from app.models import (
    Cart,
    CartItem,
    Coupon,
    CouponRedemption,
    Notification,
    Order,
    OrderItem,
    PaymentRefund,
    Product,
    User,
)
from app.routes import orders as order_routes
from app.routes import payments as payment_routes
from app.routes import coupons as coupon_routes
from app.routes import notifications as notification_routes
from app.schemas import (
    CouponValidationRequest,
    OrderCreate,
    PaymentVerificationRequest,
)


class Phase6ServiceTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.customer = self.add_user("customer")
        self.other_customer = self.add_user("customer")
        self.admin = self.add_user("admin")
        self.vendor = self.add_user("vendor", vendor_status="approved")
        self.product = Product(
            name="Phase 6 product",
            category="Test",
            price=Decimal("100.00"),
            stock=2,
            vendor_id=self.vendor.id,
        )
        self.session.add(self.product)
        self.session.commit()
        self.session.refresh(self.product)

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_user(self, role: str, *, vendor_status: str | None = None) -> User:
        user = User(
            full_name=f"Phase 6 {role}",
            email=f"{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=True,
            vendor_status=vendor_status,
        )
        self.session.add(user)
        self.session.commit()
        self.session.refresh(user)
        return user

    def add_order(
        self,
        *,
        customer: User | None = None,
        status_value: str = "delivered",
        payment_status: str = "paid",
        delivered_at: datetime | None = None,
    ) -> Order:
        order = Order(
            user_id=(customer or self.customer).id,
            shipping_address="100 Test Road, Example City",
            total_amount=Decimal("100.00"),
            subtotal_amount=Decimal("100.00"),
            discount_amount=Decimal("0.00"),
            status=status_value,
            payment_status=payment_status,
            razorpay_payment_id=f"pay_{uuid4().hex[:16]}",
            delivered_at=delivered_at or datetime.now(timezone.utc),
        )
        self.session.add(order)
        self.session.flush()
        item = OrderItem(
            order_id=order.id,
            product_id=self.product.id,
            product_name=self.product.name,
            quantity=1,
            unit_price=Decimal("100.00"),
            line_total=Decimal("100.00"),
        )
        self.session.add(item)
        self.session.commit()
        self.session.refresh(order)
        return order

    def add_coupon(self, **overrides) -> Coupon:
        values = {
            "code": "SAVE10",
            "discount_type": "percentage",
            "discount_value": Decimal("10.00"),
            "minimum_subtotal": Decimal("50.00"),
            "starts_at": datetime.now(timezone.utc) - timedelta(days=1),
            "max_redemptions": 2,
            "per_customer_limit": 1,
            "is_active": True,
            "created_by_admin_id": self.admin.id,
        }
        values.update(overrides)
        coupon = Coupon(**values)
        self.session.add(coupon)
        self.session.commit()
        self.session.refresh(coupon)
        return coupon

    def test_coupon_discount_and_customer_limit_are_server_checked(self):
        coupon = self.add_coupon()
        discount = coupon_service.calculate_coupon_discount(
            self.session,
            customer_id=self.customer.id,
            coupon=coupon,
            subtotal=Decimal("199.99"),
        )
        self.assertEqual(discount, Decimal("20.00"))

        order = self.add_order()
        self.session.add(
            CouponRedemption(
                coupon_id=coupon.id,
                user_id=self.customer.id,
                order_id=order.id,
                discount_amount=Decimal("10.00"),
            )
        )
        self.session.commit()
        with self.assertRaises(HTTPException) as error:
            coupon_service.calculate_coupon_discount(
                self.session,
                customer_id=self.customer.id,
                coupon=coupon,
                subtotal=Decimal("199.99"),
            )
        self.assertEqual(error.exception.status_code, 409)

    def test_coupon_reservations_consume_limits_until_cancelled_or_paid(self):
        coupon = self.add_coupon(
            max_redemptions=1,
            per_customer_limit=1,
        )
        reserved_order = self.add_order(
            status_value="pending",
            payment_status="pending",
        )
        reservation = CouponRedemption(
            coupon_id=coupon.id,
            user_id=self.customer.id,
            order_id=reserved_order.id,
            discount_amount=Decimal("10.00"),
            status="reserved",
        )
        self.session.add(reservation)
        self.session.commit()

        with self.assertRaises(HTTPException) as reserved_limit:
            coupon_service.calculate_coupon_discount(
                self.session,
                customer_id=self.customer.id,
                coupon=coupon,
                subtotal=Decimal("100.00"),
            )
        self.assertEqual(reserved_limit.exception.status_code, 409)
        with self.assertRaises(HTTPException) as global_reservation_limit:
            coupon_service.calculate_coupon_discount(
                self.session,
                customer_id=self.other_customer.id,
                coupon=coupon,
                subtotal=Decimal("100.00"),
            )
        self.assertIn("redemption limit", global_reservation_limit.exception.detail)

        coupon_service.redeem_coupon_for_order(self.session, reserved_order.id)
        self.session.commit()
        self.session.refresh(reservation)
        self.assertEqual(reservation.status, "redeemed")
        formatted = coupon_service.format_coupon(self.session, coupon)
        self.assertEqual(formatted["redemption_count"], 1)
        self.assertEqual(formatted["reservation_count"], 0)

        cancelled_order = self.add_order(
            status_value="pending",
            payment_status="pending",
        )
        self.session.add(
            CouponRedemption(
                coupon_id=coupon.id,
                user_id=self.other_customer.id,
                order_id=cancelled_order.id,
                discount_amount=Decimal("10.00"),
                status="reserved",
            )
        )
        self.session.commit()
        coupon_service.release_coupon_reservation(
            self.session,
            cancelled_order.id,
        )
        self.session.commit()
        self.assertIsNone(
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == cancelled_order.id)
            .first()
        )

    def test_order_coupon_reservation_is_redeemed_on_payment_or_released_on_cancel(self):
        coupon = self.add_coupon(
            code="PAY10",
            max_redemptions=2,
            per_customer_limit=2,
        )
        cart = Cart(user_id=self.customer.id)
        self.session.add(cart)
        self.session.flush()
        self.session.add(
            CartItem(
                cart_id=cart.id,
                product_id=self.product.id,
                quantity=1,
            )
        )
        self.session.commit()

        order = order_routes.create_order(
            OrderCreate(
                shipping_address="100 Test Road, Example City",
                coupon_code=coupon.code,
            ),
            self.session,
            self.customer,
        )
        reservation = (
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == order.id)
            .one()
        )
        self.assertEqual(reservation.status, "reserved")
        self.assertEqual(order.total_amount, Decimal("139.00"))
        self.assertEqual(order.delivery_fee, Decimal("49.00"))

        order.razorpay_order_id = "order_phase6_payment"
        self.session.commit()
        client = Mock()
        client.payment.fetch.return_value = {
            "order_id": order.razorpay_order_id,
            "currency": "INR",
            "status": "captured",
            "amount": 13900,
        }
        with patch(
            "app.routes.payments.get_razorpay_client",
            return_value=client,
        ):
            payment_routes.verify_payment(
                PaymentVerificationRequest(
                    razorpay_order_id=order.razorpay_order_id,
                    razorpay_payment_id="pay_phase6_payment",
                    razorpay_signature="signature",
                ),
                self.session,
                self.customer,
            )
        self.session.refresh(reservation)
        self.assertEqual(reservation.status, "redeemed")

        cancellation_coupon = self.add_coupon(
            code="CANCEL10",
            max_redemptions=2,
            per_customer_limit=2,
        )
        cart = self.session.query(Cart).filter_by(user_id=self.customer.id).one()
        self.session.add(
            CartItem(
                cart_id=cart.id,
                product_id=self.product.id,
                quantity=1,
            )
        )
        self.session.commit()
        cancellable_order = order_routes.create_order(
            OrderCreate(
                shipping_address="100 Test Road, Example City",
                coupon_code=cancellation_coupon.code,
            ),
            self.session,
            self.customer,
        )
        order_routes.cancel_order(
            cancellable_order.id,
            self.session,
            self.customer,
        )
        self.assertIsNone(
            self.session.query(CouponRedemption)
            .filter(CouponRedemption.order_id == cancellable_order.id)
            .first()
        )

    def test_coupon_rejects_expired_low_subtotal_and_free_order(self):
        expired = self.add_coupon(
            expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)
        )
        with self.assertRaises(HTTPException):
            coupon_service.calculate_coupon_discount(
                self.session,
                customer_id=self.customer.id,
                coupon=expired,
                subtotal=Decimal("100.00"),
            )

        minimum_coupon = self.add_coupon(
            code="MINIMUM",
            minimum_subtotal=Decimal("200.00"),
        )
        with self.assertRaises(HTTPException):
            coupon_service.calculate_coupon_discount(
                self.session,
                customer_id=self.customer.id,
                coupon=minimum_coupon,
                subtotal=Decimal("100.00"),
            )

        full_coupon = self.add_coupon(
            code="FULL100",
            discount_value=Decimal("100.00"),
            minimum_subtotal=Decimal("0.00"),
        )
        with self.assertRaises(HTTPException) as error:
            coupon_service.calculate_coupon_discount(
                self.session,
                customer_id=self.customer.id,
                coupon=full_coupon,
                subtotal=Decimal("100.00"),
            )
        self.assertIn("cannot make an order free", error.exception.detail)

    def test_review_requires_delivered_paid_purchase_and_is_customer_owned(self):
        with self.assertRaises(HTTPException) as no_purchase:
            review_service.create_customer_review(
                self.session,
                customer_id=self.customer.id,
                product_id=self.product.id,
                rating=5,
                body="Excellent product",
            )
        self.assertEqual(no_purchase.exception.status_code, 403)

        order = self.add_order(status_value="processing")
        with self.assertRaises(HTTPException):
            review_service.create_customer_review(
                self.session,
                customer_id=self.customer.id,
                product_id=self.product.id,
                rating=5,
                body="Excellent product",
            )
        order.status = "delivered"
        self.session.commit()

        review = review_service.create_customer_review(
            self.session,
            customer_id=self.customer.id,
            product_id=self.product.id,
            rating=5,
            body="  Excellent product  ",
        )
        self.assertEqual(review["body"], "Excellent product")
        self.assertTrue(review["verified_purchase"])
        with self.assertRaises(HTTPException) as duplicate:
            review_service.create_customer_review(
                self.session,
                customer_id=self.customer.id,
                product_id=self.product.id,
                rating=4,
                body="Second review",
            )
        self.assertEqual(duplicate.exception.status_code, 409)
        with self.assertRaises(HTTPException) as not_owner:
            review_service.update_customer_review(
                self.session,
                customer_id=self.other_customer.id,
                review_id=review["id"],
                rating=1,
                body=None,
            )
        self.assertEqual(not_owner.exception.status_code, 404)

    def test_customer_return_requires_paid_delivered_order_within_window(self):
        unpaid_order = self.add_order(payment_status="pending")
        with self.assertRaises(HTTPException) as unpaid:
            return_service.create_customer_return_request(
                self.session,
                customer_id=self.customer.id,
                order_id=unpaid_order.id,
                reason="Changed mind",
                details="The order is no longer needed.",
            )
        self.assertEqual(unpaid.exception.status_code, 409)

        expired_order = self.add_order(
            delivered_at=datetime.now(timezone.utc) - timedelta(days=8)
        )
        with self.assertRaises(HTTPException) as expired:
            return_service.create_customer_return_request(
                self.session,
                customer_id=self.customer.id,
                order_id=expired_order.id,
                reason="Changed mind",
                details="The order is no longer needed.",
            )
        self.assertEqual(expired.exception.status_code, 409)

        eligible_order = self.add_order()
        request = return_service.create_customer_return_request(
            self.session,
            customer_id=self.customer.id,
            order_id=eligible_order.id,
            reason="Changed mind",
            details="The order is no longer needed.",
        )
        self.assertEqual(request["status"], "pending")
        self.assertEqual(unread_count(self.session, self.customer.id), 1)

        with self.assertRaises(HTTPException) as duplicate:
            return_service.create_customer_return_request(
                self.session,
                customer_id=self.customer.id,
                order_id=eligible_order.id,
                reason="Changed mind",
                details="The order is no longer needed.",
            )
        self.assertEqual(duplicate.exception.status_code, 409)

    def test_return_request_requires_the_order_owner(self):
        order = self.add_order()
        with self.assertRaises(HTTPException) as not_owner:
            return_service.create_customer_return_request(
                self.session,
                customer_id=self.other_customer.id,
                order_id=order.id,
                reason="Changed mind",
                details="The order is no longer needed.",
            )
        self.assertEqual(not_owner.exception.status_code, 404)

    def test_tracking_and_notification_reads_enforce_order_ownership(self):
        order = self.add_order(customer=self.customer)
        with self.assertRaises(HTTPException) as tracking_denied:
            order_routes.get_order_tracking(
                order.id,
                self.session,
                self.other_customer,
            )
        self.assertEqual(tracking_denied.exception.status_code, 404)

        notification = Notification(
            user_id=self.customer.id,
            category="order",
            title="Order update",
            body="The order is processing.",
            order_id=order.id,
        )
        self.session.add(notification)
        self.session.commit()
        with self.assertRaises(HTTPException) as notification_denied:
            notification_routes.mark_notification_read(
                notification.id,
                self.session,
                self.other_customer,
            )
        self.assertEqual(notification_denied.exception.status_code, 404)
        self.session.refresh(notification)
        self.assertIsNone(notification.read_at)

        notification_routes.mark_notification_read(
            notification.id,
            self.session,
            self.customer,
        )
        self.session.refresh(notification)
        self.assertIsNotNone(notification.read_at)

    def test_payment_order_creation_uses_inr_paise_and_reuses_provider_order(self):
        order = self.add_order(
            status_value="pending",
            payment_status="pending",
        )
        client = Mock()
        client.order.create.return_value = {"id": "order_test_checkout"}
        with (
            patch(
                "app.routes.payments.get_razorpay_client",
                return_value=client,
            ),
            patch(
                "app.routes.payments.get_razorpay_key_id",
                return_value="rzp_test_public_key",
            ),
        ):
            first = payment_routes.create_payment_order(
                order.id,
                self.session,
                self.customer,
            )
            second = payment_routes.create_payment_order(
                order.id,
                self.session,
                self.customer,
            )

        self.assertEqual(first.amount, 10000)
        self.assertEqual(first.currency, "INR")
        self.assertEqual(first.razorpay_key_id, "rzp_test_public_key")
        self.assertEqual(second.razorpay_order_id, "order_test_checkout")
        client.order.create.assert_called_once_with(
            data={
                "amount": 10000,
                "currency": "INR",
                "receipt": f"nexcart-{order.id}",
            }
        )

    def test_coupon_preview_keeps_free_delivery_threshold_pre_discount(self):
        self.product.price = Decimal("500.00")
        cart = Cart(user_id=self.customer.id)
        self.session.add(cart)
        self.session.flush()
        self.session.add(
            CartItem(
                cart_id=cart.id,
                product_id=self.product.id,
                quantity=1,
            )
        )
        coupon = self.add_coupon(
            code="THRESHOLD10",
            discount_type="percentage",
            discount_value=Decimal("10.00"),
            minimum_subtotal=Decimal("0.00"),
        )
        self.session.commit()

        preview = coupon_routes.validate_coupon(
            CouponValidationRequest(code=coupon.code),
            self.session,
            self.customer,
        )

        self.assertEqual(preview["subtotal_amount"], Decimal("500.00"))
        self.assertEqual(preview["discount_amount"], Decimal("50.00"))
        self.assertEqual(preview["delivery_fee"], Decimal("0.00"))
        self.assertEqual(preview["total_amount"], Decimal("450.00"))

    def test_delivery_fee_threshold_boundaries(self):
        self.assertEqual(
            delivery_fee_for_subtotal(Decimal("498.99")),
            Decimal("49.00"),
        )
        self.assertEqual(
            delivery_fee_for_subtotal(Decimal("499.00")),
            Decimal("0.00"),
        )

    def test_payment_verification_checks_owner_signature_and_provider_fields(self):
        order = self.add_order(
            status_value="pending",
            payment_status="pending",
        )
        order.razorpay_order_id = "order_test_verify"
        self.session.commit()
        request = PaymentVerificationRequest(
            razorpay_order_id=order.razorpay_order_id,
            razorpay_payment_id="pay_test_verify",
            razorpay_signature="test_signature",
        )
        client = Mock()
        with patch(
            "app.routes.payments.get_razorpay_client",
            return_value=client,
        ) as get_client:
            with self.assertRaises(HTTPException) as ownership:
                payment_routes.verify_payment(
                    request,
                    self.session,
                    self.other_customer,
                )
        self.assertEqual(ownership.exception.status_code, 404)
        get_client.assert_not_called()

        client.utility.verify_payment_signature.side_effect = ValueError(
            "invalid signature"
        )
        with patch(
            "app.routes.payments.get_razorpay_client",
            return_value=client,
        ):
            with self.assertRaises(HTTPException) as signature:
                payment_routes.verify_payment(
                    request,
                    self.session,
                    self.customer,
                )
        self.assertEqual(signature.exception.status_code, 400)
        client.payment.fetch.assert_not_called()

        client.utility.verify_payment_signature.side_effect = None
        invalid_provider_payments = (
            (
                {
                    "order_id": "order_another",
                    "currency": "INR",
                    "status": "captured",
                    "amount": 10000,
                },
                400,
            ),
            (
                {
                    "order_id": order.razorpay_order_id,
                    "currency": "USD",
                    "status": "captured",
                    "amount": 10000,
                },
                400,
            ),
            (
                {
                    "order_id": order.razorpay_order_id,
                    "currency": "INR",
                    "status": "authorized",
                    "amount": 10000,
                },
                409,
            ),
            (
                {
                    "order_id": order.razorpay_order_id,
                    "currency": "INR",
                    "status": "captured",
                    "amount": 9999,
                },
                400,
            ),
        )
        for payment, expected_status in invalid_provider_payments:
            with self.subTest(payment=payment):
                client.payment.fetch.return_value = payment
                with patch(
                    "app.routes.payments.get_razorpay_client",
                    return_value=client,
                ):
                    with self.assertRaises(HTTPException) as rejected:
                        payment_routes.verify_payment(
                            request,
                            self.session,
                            self.customer,
                        )
                self.assertEqual(
                    rejected.exception.status_code,
                    expected_status,
                )
                self.session.expire_all()
                persisted_order = self.session.get(Order, order.id)
                self.assertEqual(persisted_order.payment_status, "pending")

    def test_successful_payment_is_owner_scoped_and_not_processed_twice(self):
        order = self.add_order(
            status_value="pending",
            payment_status="pending",
        )
        order.razorpay_order_id = "order_test_idempotent"
        self.session.commit()
        client = Mock()
        client.payment.fetch.return_value = {
            "order_id": order.razorpay_order_id,
            "currency": "INR",
            "status": "captured",
            "amount": 10000,
        }
        request = PaymentVerificationRequest(
            razorpay_order_id=order.razorpay_order_id,
            razorpay_payment_id="pay_test_idempotent",
            razorpay_signature="test_signature",
        )
        with patch(
            "app.routes.payments.get_razorpay_client",
            return_value=client,
        ):
            result = payment_routes.verify_payment(
                request,
                self.session,
                self.customer,
            )
            self.assertEqual(result.payment_status, "paid")
            with self.assertRaises(HTTPException) as duplicate:
                payment_routes.verify_payment(
                    request,
                    self.session,
                    self.customer,
                )
        self.assertEqual(duplicate.exception.status_code, 400)
        client.payment.fetch.assert_called_once_with("pay_test_idempotent")

    def test_customer_can_resubmit_after_rejection_within_return_window(self):
        order = self.add_order()
        first_request = return_service.create_customer_return_request(
            self.session,
            customer_id=self.customer.id,
            order_id=order.id,
            reason="Damaged item",
            details="The item arrived with visible damage.",
        )
        rejected = return_service.decide_return_request(
            self.session,
            request_id=first_request["id"],
            admin_id=self.admin.id,
            decision="reject",
            rejection_reason="R" * 500,
        )
        self.assertEqual(rejected["status"], "rejected")

        second_request = return_service.create_customer_return_request(
            self.session,
            customer_id=self.customer.id,
            order_id=order.id,
            reason="Damaged item",
            details="I am submitting the request again with more details.",
        )
        self.assertNotEqual(first_request["id"], second_request["id"])
        requests = return_service.list_customer_return_requests(
            self.session,
            self.customer.id,
        )
        self.assertEqual(len([item for item in requests if item["order_id"] == order.id]), 2)
        limited_requests = return_service.list_customer_return_requests(
            self.session,
            self.customer.id,
            order_id=order.id,
            limit=1,
        )
        self.assertEqual(len(limited_requests), 1)
        self.assertEqual(limited_requests[0]["order_id"], order.id)

        notifications = (
            self.session.query(Notification)
            .filter(Notification.user_id == self.customer.id)
            .all()
        )
        self.assertTrue(all(len(item.body) <= 500 for item in notifications))
        rejection_notice = next(
            item for item in notifications if "declined" in item.body
        )
        self.assertNotIn("R" * 50, rejection_notice.body)

    def test_return_decision_notifies_customer_and_refund_runs_only_on_approval(self):
        order = self.add_order()
        request = return_service.create_customer_return_request(
            self.session,
            customer_id=self.customer.id,
            order_id=order.id,
            reason="Changed mind",
            details="The order is no longer needed.",
        )

        with patch(
            "app.core.return_service.create_refund_operation"
        ) as create_refund:
            rejected = return_service.decide_return_request(
                self.session,
                request_id=request["id"],
                admin_id=self.admin.id,
                decision="reject",
                rejection_reason="The return window was reviewed.",
            )
            create_refund.assert_not_called()
        self.assertEqual(rejected["status"], "rejected")
        self.assertEqual(unread_count(self.session, self.customer.id), 2)

        second_order = self.add_order(customer=self.other_customer)
        approved_request = return_service.create_customer_return_request(
            self.session,
            customer_id=self.other_customer.id,
            order_id=second_order.id,
            reason="Changed mind",
            details="The order is no longer needed.",
        )

        def create_mock_refund(db, *, order_id, admin_user_id):
            refund = PaymentRefund(
                order_id=order_id,
                payment_id=f"pay_{uuid4().hex[:16]}",
                amount=10000,
                captured_amount=10000,
                currency="INR",
                status="pending",
                idempotency_key=uuid4().hex,
                receipt=uuid4().hex,
                request_body="{}",
                initiated_by_admin_id=admin_user_id,
            )
            db.add(refund)
            db.commit()
            db.refresh(refund)
            return refund

        def initiate_mock(db, refund_id):
            refund = db.get(PaymentRefund, refund_id)
            refund.status = "processed"
            db.commit()
            db.refresh(refund)
            return refund

        with (
            patch(
                "app.core.return_service.create_refund_operation",
                side_effect=create_mock_refund,
            ) as create_refund,
            patch(
                "app.core.return_service.initiate_razorpay_refund",
                side_effect=initiate_mock,
            ) as initiate_refund,
        ):
            approved = return_service.decide_return_request(
                self.session,
                request_id=approved_request["id"],
                admin_id=self.admin.id,
                decision="approve",
                rejection_reason=None,
            )
        create_refund.assert_called_once()
        initiate_refund.assert_called_once()
        self.assertEqual(approved["status"], "refunded")
        self.assertEqual(approved["payment_refund"].status, "processed")
        self.assertEqual(unread_count(self.session, self.other_customer.id), 3)

    def test_notification_count_is_customer_scoped(self):
        self.session.add(
            Notification(
                user_id=self.customer.id,
                category="order",
                title="Order placed",
                body="Your order was placed.",
            )
        )
        self.session.add(
            Notification(
                user_id=self.other_customer.id,
                category="order",
                title="Order placed",
                body="Your order was placed.",
            )
        )
        self.session.commit()
        self.assertEqual(unread_count(self.session, self.customer.id), 1)
