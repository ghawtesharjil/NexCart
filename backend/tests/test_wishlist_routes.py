import asyncio
import json
import unittest
from decimal import Decimal
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.dependencies import get_current_customer, require_roles
from app.database import Base, get_db
from app.models import Product, User
from app.routes import cart as cart_routes
from app.routes import wishlists as wishlist_routes
from app.routes.wishlists import router
from app.schemas import CartItemAdd, WishlistItemAddRequest, WishlistMergeRequest

app = FastAPI()
app.include_router(router)


class WishlistRouteContractTests(unittest.TestCase):
    def test_every_wishlist_route_requires_customer_authorization(self):
        self.assertGreater(len(router.routes), 0)
        for route in router.routes:
            dependency_calls = {
                dependency.call for dependency in route.dependant.dependencies
            }
            self.assertIn(get_current_customer, dependency_calls, route.path)

    def test_role_guard_rejects_vendor_and_admin_accounts(self):
        customer_only = require_roles("customer")
        for role in ("vendor", "admin"):
            user = User(
                id=1,
                full_name="Wishlist authorization test",
                email=f"{role}@example.test",
                hashed_password="test-hash",
                role=role,
                is_active=True,
            )
            with self.subTest(role=role):
                with self.assertRaises(HTTPException) as error:
                    customer_only(user)
                self.assertEqual(error.exception.status_code, 403)

    def test_guest_merge_schema_accepts_only_positive_strict_integer_ids(self):
        request = WishlistMergeRequest.model_validate(
            {"product_ids": [1, 2, 1]}
        )
        self.assertEqual(request.product_ids, [1, 2, 1])

        for invalid_ids in ([0], [-1], [True], [], list(range(1, 502))):
            with self.subTest(invalid_ids=invalid_ids[:2]):
                with self.assertRaises(ValidationError):
                    WishlistMergeRequest.model_validate(
                        {"product_ids": invalid_ids}
                    )

    def test_openapi_exposes_the_persistent_wishlist_contract(self):
        paths = app.openapi()["paths"]
        self.assertIn("/wishlists/", paths)
        self.assertIn("/wishlists/merge", paths)
        self.assertIn("/wishlists/{wishlist_id}/items/{product_id}/move", paths)
        self.assertIn("get", paths["/wishlists/"])
        self.assertIn("post", paths["/wishlists/"])


class WishlistRouteIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        with self.session_factory() as session:
            self.customer = self.add_user(session, "customer")
            self.other_customer = self.add_user(session, "customer")
            vendor = self.add_user(
                session,
                "vendor",
                vendor_status="approved",
            )
            self.product = Product(
                name="Wishlist route product",
                category="Integration",
                price=Decimal("12.50"),
                stock=3,
                image_url="https://example.test/wishlist-product.png",
                vendor_id=vendor.id,
            )
            session.add(self.product)
            session.commit()
            session.refresh(self.product)
            self.customer_id = self.customer.id
            self.other_customer_id = self.other_customer.id
            self.product_id = self.product.id

        self.current_customer_id = self.customer_id

    def tearDown(self):
        self.engine.dispose()

    def add_user(
        self,
        session,
        role: str,
        *,
        vendor_status: str | None = None,
    ) -> User:
        user = User(
            full_name=f"Wishlist integration {role}",
            email=f"{role}-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=True,
            vendor_status=vendor_status,
        )
        session.add(user)
        session.flush()
        return user

    def default_wishlist_id(self) -> int:
        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            lists = wishlist_routes.list_wishlists(session, customer)
        self.assertEqual(len(lists), 1)
        self.assertTrue(lists[0]["is_default"])
        return lists[0]["id"]

    def test_authenticated_get_endpoint_returns_customer_scoped_defaults(self):
        active_customer = self.customer

        def customer_override():
            return active_customer

        def database_override():
            with self.session_factory() as session:
                yield session

        app.dependency_overrides[get_current_customer] = customer_override
        app.dependency_overrides[get_db] = database_override

        async def request_wishlists():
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
                    "path": "/wishlists/",
                    "raw_path": b"/wishlists/",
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

        try:
            customer_status, customer_lists = asyncio.run(request_wishlists())
            active_customer = self.other_customer
            other_status, other_lists = asyncio.run(request_wishlists())
        finally:
            app.dependency_overrides.clear()

        self.assertEqual(customer_status, 200)
        self.assertEqual(other_status, 200)
        self.assertEqual(len(customer_lists), 1)
        self.assertEqual(len(other_lists), 1)
        self.assertTrue(customer_lists[0]["is_default"])
        self.assertTrue(other_lists[0]["is_default"])
        self.assertEqual(customer_lists[0]["product_ids"], [])
        self.assertEqual(other_lists[0]["product_ids"], [])
        self.assertNotEqual(customer_lists[0]["id"], other_lists[0]["id"])

    def test_add_read_remove_duplicate_and_add_wishlist_product_to_cart(self):
        wishlist_id = self.default_wishlist_id()
        payload = WishlistItemAddRequest(product_id=self.product_id)

        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            added = wishlist_routes.add_wishlist_item(
                payload,
                wishlist_id,
                session,
                customer,
            )
        self.assertEqual(added["total"], 1)
        self.assertEqual(added["product_ids"], [self.product_id])

        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            duplicate = wishlist_routes.add_wishlist_item(
                payload,
                wishlist_id,
                session,
                customer,
            )
        self.assertEqual(duplicate["total"], 1)

        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            retrieved = wishlist_routes.get_wishlist(
                wishlist_id,
                page=1,
                page_size=24,
                db=session,
                current_user=customer,
            )
        saved_product = retrieved["items"][0]["product"]
        self.assertEqual(saved_product.id, self.product_id)
        self.assertEqual(saved_product.name, "Wishlist route product")
        self.assertEqual(
            Decimal(str(saved_product.price)),
            Decimal("12.50"),
        )
        self.assertEqual(
            saved_product.image_url,
            "https://example.test/wishlist-product.png",
        )

        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            cart = cart_routes.add_to_cart(
                CartItemAdd(product_id=self.product_id, quantity=1),
                session,
                customer,
            )
        self.assertEqual(cart["items"][0]["product_id"], self.product_id)

        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            wishlist_routes.remove_wishlist_item(
                wishlist_id,
                self.product_id,
                session,
                customer,
            )
        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            empty = wishlist_routes.get_wishlist(
                wishlist_id,
                page=1,
                page_size=24,
                db=session,
                current_user=customer,
            )
        self.assertEqual(empty["items"], [])
        self.assertEqual(empty["total"], 0)

    def test_wishlist_persists_between_requests_and_is_customer_owned(self):
        wishlist_id = self.default_wishlist_id()
        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            wishlist_routes.add_wishlist_item(
                WishlistItemAddRequest(product_id=self.product_id),
                wishlist_id,
                session,
                customer,
            )

        self.current_customer_id = self.other_customer_id
        with self.session_factory() as session:
            other_customer = session.get(User, self.current_customer_id)
            other_lists = wishlist_routes.list_wishlists(
                session,
                other_customer,
            )
            self.assertEqual(other_lists[0]["product_ids"], [])
            with self.assertRaises(HTTPException) as denied:
                wishlist_routes.get_wishlist(
                    wishlist_id,
                    page=1,
                    page_size=24,
                    db=session,
                    current_user=other_customer,
                )
        self.assertEqual(denied.exception.status_code, 404)

        self.current_customer_id = self.customer_id
        with self.session_factory() as session:
            customer = session.get(User, self.current_customer_id)
            persisted = wishlist_routes.get_wishlist(
                wishlist_id,
                page=1,
                page_size=24,
                db=session,
                current_user=customer,
            )
        self.assertEqual(persisted["product_ids"], [self.product_id])
