import unittest
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.models import Product, User
from app.routes import cart as cart_routes
from app.routes import orders as order_routes
from app.schemas import CartItemAdd, CartItemUpdate, OrderCreate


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
        order = order_routes.create_order(
            OrderCreate(
                shipping_address="1 Regression Road, Test City",
            ),
            self.session,
            self.customer,
        )
        self.assertEqual(order.total_amount, Decimal("51.00"))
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

        cancelled = order_routes.cancel_order(
            order.id,
            self.session,
            self.customer,
        )
        self.assertEqual(cancelled.status, "cancelled")
        self.session.refresh(self.product)
        self.assertEqual(self.product.stock, 3)
