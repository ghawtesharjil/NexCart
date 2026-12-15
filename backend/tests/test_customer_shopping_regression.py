import unittest
from decimal import Decimal
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.dependencies import get_current_user
from app.database import Base, get_db
from app.models import Notification, PaymentRefund, Product, User
from app.routes import cart as cart_routes
from app.routes import orders as order_routes
from app.schemas import CartItemAdd, CartItemUpdate, OrderCreate, OrderResponse


class CustomerShoppingRegressionTests(unittest.TestCase):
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
        self.vendor = self.add_user("vendor", "approved")
        self.product = Product(
            name="Checkout regression product",
            description="A product used for isolated checkout tests",
            price=Decimal("25.50"),
            stock=3,
            category="Regression",
            vendor_id=self.vendor.id,
        )
        self.session.add(self.product)
        self.session.commit()
        self.session.refresh(self.product)

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_user(self, role: str, vendor_status: str | None = None) -> User:
        user = User(
            full_name=f"Shopping regression {role}",
            email=f"{role}-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=True,
            vendor_status=vendor_status,
        )
        self.session.add(user)
        self.session.commit()
        self.session.refresh(user)
        return user

    def test_cart_mutations_are_stock_checked_and_customer_scoped(self):
        with self.assertRaises(HTTPException) as excessive_stock:
            cart_routes.add_to_cart(
                CartItemAdd(product_id=self.product.id, quantity=4),
                self.session,
                self.customer,
            )
        self.assertEqual(excessive_stock.exception.status_code, 400)

        cart = cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=2),
            self.session,
            self.customer,
        )
        item_id = cart["items"][0]["id"]
        self.assertEqual(cart["total_amount"], Decimal("51.00"))

        for mutation in (
            lambda: cart_routes.update_cart_item(
                item_id,
                CartItemUpdate(quantity=1),
                self.session,
                self.other_customer,
            ),
            lambda: cart_routes.remove_cart_item(
                item_id,
                self.session,
                self.other_customer,
            ),
        ):
            with self.subTest(mutation=mutation):
                with self.assertRaises(HTTPException) as denied:
                    mutation()
                self.assertEqual(denied.exception.status_code, 404)

        updated = cart_routes.update_cart_item(
            item_id,
            CartItemUpdate(quantity=3),
            self.session,
            self.customer,
        )
        self.assertEqual(updated["items"][0]["quantity"], 3)
        removed = cart_routes.remove_cart_item(
            item_id,
            self.session,
            self.customer,
        )
        self.assertEqual(removed["items"], [])

    def test_checkout_consumes_stock_and_order_history_is_customer_scoped(self):
        cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=2),
            self.session,
            self.customer,
        )
        checkout_tasks = BackgroundTasks()
        order = order_routes.create_order(
            OrderCreate(
                shipping_address="1 Regression Road, Test City",
            ),
            self.session,
            self.customer,
            checkout_tasks,
        )
        self.assertEqual(
            [task.func for task in checkout_tasks.tasks],
            [order_routes.sync_product_knowledge],
        )
        self.assertEqual(checkout_tasks.tasks[0].args, (self.product.id,))
        self.assertEqual(order.subtotal_amount, Decimal("51.00"))
        self.assertEqual(order.delivery_fee, Decimal("49.00"))
        self.assertEqual(order.total_amount, Decimal("100.00"))
        self.assertTrue(order.customer_can_cancel)
        self.session.refresh(self.product)
        self.assertEqual(self.product.stock, 1)

        self.assertEqual(
            [owned.id for owned in order_routes.get_my_orders(
                self.session,
                self.customer,
            )],
            [order.id],
        )
        self.assertEqual(
            order_routes.get_my_orders(self.session, self.other_customer),
            [],
        )
        with self.assertRaises(HTTPException) as order_denied:
            order_routes.get_order_details(
                order.id,
                self.session,
                self.other_customer,
            )
        self.assertEqual(order_denied.exception.status_code, 404)

        cancellation_tasks = BackgroundTasks()
        cancelled = order_routes.cancel_order(
            order.id,
            self.session,
            self.customer,
            cancellation_tasks,
        )
        self.assertEqual(
            [task.func for task in cancellation_tasks.tasks],
            [order_routes.sync_product_knowledge],
        )
        self.assertEqual(cancellation_tasks.tasks[0].args, (self.product.id,))
        self.assertEqual(cancelled.status, "cancelled")
        tracking = order_routes.get_order_tracking(
            order.id,
            self.session,
            self.customer,
        )
        self.assertEqual(tracking["current_status"], "cancelled")
        self.assertEqual(tracking["events"][-1].new_status, "cancelled")
        self.assertEqual(
            tracking["events"][-1].actor_user_id,
            self.customer.id,
        )
        self.assertEqual(
            self.session.query(Notification)
            .filter(
                Notification.order_id == order.id,
                Notification.body == f"Order #{order.id} is now cancelled.",
            )
            .count(),
            1,
        )
        self.session.refresh(self.product)
        self.assertEqual(self.product.stock, 3)

    def test_checkout_api_accepts_no_trailing_slash(self):
        cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=1),
            self.session,
            self.customer,
        )
        app = FastAPI()
        app.include_router(order_routes.router)
        app.dependency_overrides[get_current_user] = lambda: self.customer
        app.dependency_overrides[get_db] = lambda: self.session

        with patch("app.routes.orders.sync_product_knowledge"):
            with TestClient(app, follow_redirects=False) as client:
                response = client.post(
                    "/orders",
                    json={
                        "shipping_address": "1 Regression Road, Test City",
                    },
                )

        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["user_id"], self.customer.id)
        self.assertEqual(len(response.json()["items"]), 1)

    def test_delivery_is_free_at_threshold_and_razorpay_uses_persisted_total(self):
        self.product.price = Decimal("499.00")
        self.session.commit()
        cart = cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=1),
            self.session,
            self.customer,
        )
        self.assertEqual(cart["total_amount"], Decimal("499.00"))
        self.assertEqual(cart["delivery_fee"], Decimal("0.00"))
        self.assertEqual(cart["estimated_total_amount"], Decimal("499.00"))

        order = order_routes.create_order(
            OrderCreate(shipping_address="1 Regression Road, Test City"),
            self.session,
            self.customer,
        )
        self.assertEqual(order.delivery_fee, Decimal("0.00"))
        self.assertEqual(order.total_amount, Decimal("499.00"))

        client = Mock()
        client.order.create.return_value = {"id": "order_delivery_threshold"}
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
            from app.routes import payments as payment_routes

            payment = payment_routes.create_payment_order(
                order.id,
                self.session,
                self.customer,
            )

        self.assertEqual(payment.amount, 49900)
        client.order.create.assert_called_once_with(
            data={
                "amount": 49900,
                "currency": "INR",
                "receipt": f"nexcart-{order.id}",
            }
        )

    def test_customer_cannot_cancel_paid_or_payment_session_orders(self):
        cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=1),
            self.session,
            self.customer,
        )
        order = order_routes.create_order(
            OrderCreate(shipping_address="1 Regression Road, Test City"),
            self.session,
            self.customer,
        )
        order.payment_status = "paid"
        self.session.commit()

        with self.assertRaises(HTTPException) as paid_order:
            order_routes.cancel_order(order.id, self.session, self.customer)
        self.assertEqual(paid_order.exception.status_code, 409)

        order.payment_status = "pending"
        order.razorpay_order_id = "order_payment_attempt"
        self.session.commit()
        self.assertFalse(order.customer_can_cancel)
        with self.assertRaises(HTTPException) as payment_session:
            order_routes.cancel_order(order.id, self.session, self.customer)
        self.assertEqual(payment_session.exception.status_code, 409)
        self.assertEqual(order.status, "pending")
        self.session.refresh(self.product)
        self.assertEqual(self.product.stock, 2)

    def test_vendor_order_metrics_are_paid_and_vendor_scoped(self):
        other_vendor = self.add_user("vendor", "approved")
        other_product = Product(
            name="Other vendor product",
            description="A product owned by another vendor",
            price=Decimal("10.00"),
            stock=4,
            category="Regression",
            vendor_id=other_vendor.id,
        )
        self.session.add(other_product)
        self.session.commit()
        self.session.refresh(other_product)

        cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=2),
            self.session,
            self.customer,
        )
        cart_routes.add_to_cart(
            CartItemAdd(product_id=other_product.id, quantity=1),
            self.session,
            self.customer,
        )
        order = order_routes.create_order(
            OrderCreate(shipping_address="Shared vendor order address"),
            self.session,
            self.customer,
        )

        unpaid_metrics = order_routes.get_vendor_orders(
            self.session,
            self.vendor,
        )[0]
        self.assertEqual(unpaid_metrics["items"][0]["units_sold"], 0)
        self.assertEqual(
            unpaid_metrics["items"][0]["sales_revenue"],
            Decimal("0.00"),
        )

        order.payment_status = "paid"
        order.status = "delivered"
        self.session.commit()
        paid_vendor_metrics = order_routes.get_vendor_orders(
            self.session,
            self.vendor,
        )[0]
        other_vendor_metrics = order_routes.get_vendor_orders(
            self.session,
            other_vendor,
        )[0]

        self.assertEqual(
            [item["product_id"] for item in paid_vendor_metrics["items"]],
            [self.product.id],
        )
        self.assertEqual(paid_vendor_metrics["items"][0]["units_sold"], 2)
        self.assertEqual(
            paid_vendor_metrics["items"][0]["delivered_quantity"],
            2,
        )
        self.assertEqual(
            paid_vendor_metrics["items"][0]["sales_revenue"],
            Decimal("51.00"),
        )
        self.assertEqual(
            other_vendor_metrics["items"][0]["sales_revenue"],
            Decimal("10.00"),
        )

        refund = PaymentRefund(
            order_id=order.id,
            payment_id="payment_vendor_metrics",
            amount=6100,
            captured_amount=6100,
            currency="INR",
            status="processed",
            idempotency_key="vendor-metrics-refund-idempotency",
            receipt="vendor-metrics-refund",
            request_body='{"amount":6100}',
        )
        self.session.add(refund)
        self.session.commit()
        refunded_metrics = order_routes.get_vendor_orders(
            self.session,
            self.vendor,
        )[0]

        self.assertEqual(refunded_metrics["items"][0]["units_sold"], 0)
        self.assertEqual(
            refunded_metrics["items"][0]["sales_revenue"],
            Decimal("0.00"),
        )

    def test_vendor_can_read_orders_but_cannot_update_fulfillment_status(self):
        cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=1),
            self.session,
            self.customer,
        )
        order = order_routes.create_order(
            OrderCreate(shipping_address="Vendor order access test address"),
            self.session,
            self.customer,
        )
        order.payment_status = "paid"
        self.session.commit()

        app = FastAPI()
        app.include_router(order_routes.router)
        app.dependency_overrides[get_current_user] = lambda: self.vendor
        app.dependency_overrides[get_db] = lambda: self.session

        with TestClient(app) as client:
            vendor_orders = client.get("/orders/vendor/my")
            self.assertEqual(vendor_orders.status_code, 200)
            self.assertEqual(
                [item["order_id"] for item in vendor_orders.json()],
                [order.id],
            )
            self.assertEqual(vendor_orders.json()[0]["status"], "pending")
            self.assertEqual(
                vendor_orders.json()[0]["items"][0]["product_id"],
                self.product.id,
            )

            forbidden_update = client.patch(
                f"/orders/admin/{order.id}/status",
                json={"status": "processing"},
            )
            self.assertEqual(forbidden_update.status_code, 403)

        self.session.refresh(order)
        self.assertEqual(order.status, "pending")

    def test_order_response_includes_an_existing_refund_operation(self):
        cart_routes.add_to_cart(
            CartItemAdd(product_id=self.product.id, quantity=1),
            self.session,
            self.customer,
        )
        order = order_routes.create_order(
            OrderCreate(shipping_address="1 Regression Road, Test City"),
            self.session,
            self.customer,
        )
        refund = PaymentRefund(
            order_id=order.id,
            payment_id="payment_reference",
            amount=2550,
            captured_amount=2550,
            currency="INR",
            status="pending",
            idempotency_key="refund_idempotency_key",
            receipt="nexcart-refund-test",
            request_body='{"amount":2550,"receipt":"nexcart-refund-test"}',
        )
        self.session.add(refund)
        self.session.commit()
        self.session.refresh(order)

        response = OrderResponse.model_validate(order)

        self.assertIsNotNone(response.refund)
        self.assertEqual(response.refund.id, refund.id)
        self.assertEqual(response.refund.status, "pending")

    def test_order_response_preserves_null_legacy_accounting_values(self):
        response = OrderResponse.model_validate({
            "id": 19,
            "user_id": self.customer.id,
            "shipping_address": "Existing address",
            "total_amount": "2499.00",
            "subtotal_amount": None,
            "discount_amount": None,
            "coupon_code": None,
            "status": "pending",
            "payment_status": "paid",
            "customer_can_cancel": False,
            "created_at": "2026-12-07T18:20:39.271978+05:30",
            "delivered_at": None,
            "customer_can_request_return": False,
            "has_payment_session": True,
            "razorpay_payment_id": "payment-reference",
            "items": [],
            "refund": None,
        })

        self.assertIsNone(response.subtotal_amount)
        self.assertIsNone(response.discount_amount)
