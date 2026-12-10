import asyncio
import json
import unittest
from decimal import Decimal
from uuid import uuid4

from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.dependencies import get_current_customer
from app.database import Base, get_db
from app.models import Order, ReturnRequest, User
from app.routes.orders import get_my_orders, router as orders_router
from app.routes.returns import (
    get_my_return_requests,
    router as returns_router,
)
from app.schemas import OrderResponse, ReturnRequestResponse


class CustomerHistoryRouteTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.customer = self.add_customer()
        self.other_customer = self.add_customer()

        self.order = self.add_order(self.customer)
        self.other_order = self.add_order(self.other_customer)
        self.return_request = ReturnRequest(
            order_id=self.order.id,
            user_id=self.customer.id,
            reason="Damaged item",
            details="The item arrived with visible damage.",
        )
        self.session.add(self.return_request)
        self.session.commit()

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_customer(self) -> User:
        customer = User(
            full_name="Customer history test",
            email=f"history-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role="customer",
            is_active=True,
        )
        self.session.add(customer)
        self.session.commit()
        self.session.refresh(customer)
        return customer

    def add_order(self, customer: User) -> Order:
        order = Order(
            user_id=customer.id,
            shipping_address="1 Customer History Road, Test City",
            total_amount=Decimal("19.99"),
            subtotal_amount=Decimal("19.99"),
            discount_amount=Decimal("0.00"),
            status="pending",
            payment_status="pending",
        )
        self.session.add(order)
        self.session.commit()
        self.session.refresh(order)
        return order

    def test_orders_and_returns_are_customer_scoped_and_match_response_schemas(self):
        customer_orders = get_my_orders(self.session, self.customer)
        other_customer_orders = get_my_orders(self.session, self.other_customer)
        customer_returns = get_my_return_requests(
            self.session,
            self.customer,
        )
        other_customer_returns = get_my_return_requests(
            self.session,
            self.other_customer,
        )

        self.assertEqual([order.id for order in customer_orders], [self.order.id])
        self.assertEqual(
            [order.id for order in other_customer_orders],
            [self.other_order.id],
        )
        self.assertEqual(
            [request["id"] for request in customer_returns],
            [self.return_request.id],
        )
        self.assertEqual(other_customer_returns, [])
        self.assertEqual(
            OrderResponse.model_validate(customer_orders[0]).id,
            self.order.id,
        )
        self.assertEqual(
            ReturnRequestResponse.model_validate(customer_returns[0]).id,
            self.return_request.id,
        )

    def test_http_endpoints_return_customer_scoped_order_and_return_data(self):
        app = FastAPI()
        app.include_router(orders_router)
        app.include_router(returns_router)
        active_customer = self.customer
        app.dependency_overrides[get_current_customer] = lambda: active_customer
        app.dependency_overrides[get_db] = lambda: self.session

        async def request(path: str):
            messages = []

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(message):
                messages.append(message)

            await app(
                {
                    "type": "http",
                    "asgi": {"version": "3.0"},
                    "http_version": "1.1",
                    "method": "GET",
                    "scheme": "http",
                    "path": path,
                    "raw_path": path.encode("ascii"),
                    "query_string": b"",
                    "headers": [],
                    "client": ("127.0.0.1", 1),
                    "server": ("testserver", 80),
                },
                receive,
                send,
            )
            response_start = next(
                message
                for message in messages
                if message["type"] == "http.response.start"
            )
            response_body = b"".join(
                message.get("body", b"")
                for message in messages
                if message["type"] == "http.response.body"
            )
            return response_start["status"], json.loads(response_body)

        order_status, customer_orders = asyncio.run(request("/orders/my"))
        returns_status, customer_returns = asyncio.run(request("/returns/my"))
        self.assertEqual(order_status, 200)
        self.assertEqual(returns_status, 200)
        self.assertEqual([order["id"] for order in customer_orders], [self.order.id])
        self.assertEqual(
            [request["id"] for request in customer_returns],
            [self.return_request.id],
        )

        active_customer = self.other_customer
        other_order_status, other_orders = asyncio.run(request("/orders/my"))
        other_returns_status, other_returns = asyncio.run(request("/returns/my"))
        self.assertEqual(other_order_status, 200)
        self.assertEqual(other_returns_status, 200)
        self.assertEqual(
            [order["id"] for order in other_orders],
            [self.other_order.id],
        )
        self.assertEqual(other_returns, [])
