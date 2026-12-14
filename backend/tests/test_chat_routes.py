import asyncio
import json
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import patch

from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.chat_agent import RetrievedChatContext
from app.core.chat_service import ChatServiceError
from app.core.semantic_product_search import SemanticProductSearchError
from app.core.dependencies import get_current_user
from app.database import Base, get_db
from app.models import (
    Cart,
    ChatMessage,
    ChatRateLimit,
    ChatSession,
    Order,
    User,
    Wishlist,
)
from app.schemas import ProductResponse
from app.services.chat_service import KnowledgeMatch
from app.routes.chat import router as chat_router


class ChatRouteTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.user = self.add_user("chat")
        self.other_user = self.add_user("other")
        self.active_user = self.user

        self.app = FastAPI()
        self.app.include_router(chat_router)
        self.app.dependency_overrides[get_current_user] = (
            lambda: self.active_user
        )
        self.app.dependency_overrides[get_db] = lambda: self.db

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def add_user(self, prefix: str) -> User:
        user = User(
            full_name="Chat test user",
            email=f"{prefix}-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role="customer",
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def add_order(self, customer: User) -> Order:
        order = Order(
            user_id=customer.id,
            shipping_address="Private test address",
            total_amount=Decimal("42.00"),
            subtotal_amount=Decimal("42.00"),
            discount_amount=Decimal("0.00"),
            status="shipped",
            payment_status="paid",
        )
        self.db.add(order)
        self.db.commit()
        self.db.refresh(order)
        return order

    def request(self, method: str, path: str, body=None, include_headers=False):
        body_bytes = b"" if body is None else json.dumps(body).encode("utf-8")
        headers = (
            [(b"content-type", b"application/json")]
            if body is not None
            else []
        )

        async def send_request():
            messages = []
            received = False

            async def receive():
                nonlocal received
                if received:
                    return {"type": "http.disconnect"}
                received = True
                return {
                    "type": "http.request",
                    "body": body_bytes,
                    "more_body": False,
                }

            async def send(message):
                messages.append(message)

            await self.app(
                {
                    "type": "http",
                    "asgi": {"version": "3.0"},
                    "http_version": "1.1",
                    "method": method,
                    "scheme": "http",
                    "path": path,
                    "raw_path": path.encode("ascii"),
                    "query_string": b"",
                    "headers": headers,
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
            response_data = json.loads(response_body)
            if include_headers:
                response_headers = {
                    key.decode("latin-1").lower(): value.decode("latin-1")
                    for key, value in response_start["headers"]
                }
                return (
                    response_start["status"],
                    response_data,
                    response_headers,
                )
            return response_start["status"], response_data

        return asyncio.run(send_request())

    def test_post_creates_owned_session_and_persists_both_messages(self):
        with patch(
            "app.routes.chat.generate_assistant_reply",
            return_value="A concise answer.",
        ) as generate:
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Hello"},
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(response["reply"], "A concise answer.")
        session_id = response["session_id"]
        session = self.db.get(ChatSession, session_id)
        self.assertEqual(session.user_id, self.user.id)
        messages = (
            self.db.query(ChatMessage)
            .filter(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.id)
            .all()
        )
        self.assertEqual([message.role for message in messages], ["user", "assistant"])
        self.assertEqual(generate.call_count, 1)

    def test_history_payload_uses_grounded_response_contract(self):
        with (
            patch(
                "app.routes.chat.search_product_knowledge",
                return_value=[],
            ) as search,
            patch(
                "app.routes.chat.generate_grounded_response",
                return_value=(
                    "I couldn't find a matching in-stock product.",
                    0,
                ),
            ),
        ):
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {
                    "message": "What is its price?",
                    "history": [
                        {"role": "user", "content": "Find a laptop"},
                        {
                            "role": "assistant",
                            "content": "You might like this product.",
                        },
                    ],
                },
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(
            set(response),
            {"reply", "sources_used"},
        )
        self.assertEqual(response["sources_used"], 0)
        search.assert_called_once()
        self.assertEqual(
            search.call_args.args[1],
            "Find a laptop What is its price?",
        )
        self.assertEqual(self.db.query(ChatSession).count(), 0)

    def test_grounded_greeting_skips_vector_search(self):
        with patch("app.routes.chat.search_product_knowledge") as search:
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Hi!", "history": []},
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(response["sources_used"], 0)
        self.assertIn("Hi!", response["reply"])
        search.assert_not_called()

    def test_grounded_cart_question_returns_navigation_steps(self):
        guide = SimpleNamespace(
            doc_type="policy",
            title="Shopping Cart and Checkout",
            content=(
                "1. Open Shopping cart and choose Checkout. "
                "2. Enter a shipping address and select Place order."
            ),
            in_stock=True,
        )
        with patch(
            "app.routes.chat.search_product_knowledge",
            return_value=[KnowledgeMatch(guide, 0.2)],
        ):
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Where is my cart and how do I checkout?", "history": []},
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(response["sources_used"], 1)
        self.assertIn("Shopping cart", response["reply"])
        self.assertIn("Place order", response["reply"])

    def test_grounded_confirmations_use_history_without_searching_raw_reply(self):
        guide = SimpleNamespace(
            doc_type="policy",
            title="Returns and Refunds",
            content="Approved refunds go to the original payment method.",
            in_stock=True,
        )
        history = [
            {
                "role": "assistant",
                "content": (
                    "Open My Orders to track or cancel an order. Would you "
                    "like to check our return and refund policy, or browse "
                    "available products?"
                ),
            }
        ]

        with (
            patch(
                "app.services.chat_service.search_product_knowledge",
                return_value=[KnowledgeMatch(guide, 0.2)],
            ) as confirmation_search,
            patch("app.routes.chat.search_product_knowledge") as raw_search,
        ):
            yes_status, yes_response = self.request(
                "POST",
                "/api/chat",
                {"message": "yes", "history": history},
            )
            no_status, no_response = self.request(
                "POST",
                "/api/chat",
                {"message": "no", "history": history},
            )
            standalone_status, standalone_response = self.request(
                "POST",
                "/api/chat",
                {"message": "yes", "history": []},
            )

        self.assertEqual(yes_status, 200)
        self.assertEqual(yes_response["sources_used"], 1)
        self.assertIn(guide.content, yes_response["reply"])
        confirmation_search.assert_called_once()

        self.assertEqual(no_status, 200)
        self.assertEqual(no_response["sources_used"], 0)
        self.assertIn("Got it!", no_response["reply"])

        self.assertEqual(standalone_status, 200)
        self.assertEqual(standalone_response["sources_used"], 0)
        self.assertIn("What would you like help with", standalone_response["reply"])
        raw_search.assert_not_called()

    def test_semantic_products_are_passed_to_the_assistant_and_returned(self):
        context = [
            {
                "id": 17,
                "name": "Travel laptop",
                "category": "Electronics",
                "description": "Lightweight",
                "price": "99.00",
                "stock": 3,
                "similarity": 0.81,
            }
        ]
        product = ProductResponse(
            id=17,
            name="Travel laptop",
            description="Lightweight",
            price=99,
            stock=3,
            category="Electronics",
            vendor_id=4,
            image_url=None,
        )
        with (
            patch(
                "app.routes.chat.retrieve_chat_context",
                return_value=RetrievedChatContext(
                    product_context=context,
                    products=[product],
                ),
            ),
            patch(
                "app.routes.chat.generate_assistant_reply",
                return_value="This laptop is lightweight.",
            ) as generate,
        ):
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Recommend a lightweight travel laptop"},
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(response["reply"], "This laptop is lightweight.")
        self.assertEqual(response["products"][0]["id"], 17)
        self.assertEqual(
            generate.call_args.kwargs["product_context"],
            context,
        )

    def test_semantic_search_failure_does_not_call_model_or_persist_chat(self):
        with (
            patch(
                "app.routes.chat.retrieve_chat_context",
                side_effect=SemanticProductSearchError("internal detail"),
            ),
            patch("app.routes.chat.generate_assistant_reply") as generate,
        ):
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Find a laptop"},
            )

        self.assertEqual(response_status, 503)
        self.assertEqual(
            response["detail"],
            "Product search is temporarily unavailable.",
        )
        generate.assert_not_called()
        self.assertEqual(self.db.query(ChatMessage).count(), 0)

    def test_existing_session_history_is_user_scoped_and_loaded(self):
        session_id = str(uuid4())
        self.db.add(ChatSession(session_id=session_id, user_id=self.user.id))
        self.db.add(
            ChatMessage(
                user_id=self.user.id,
                session_id=session_id,
                role="user",
                content="Earlier question",
            )
        )
        self.db.commit()

        with patch(
            "app.routes.chat.generate_assistant_reply",
            return_value="Next answer.",
        ) as generate:
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Follow-up", "session_id": session_id},
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(response["session_id"], session_id)
        history = generate.call_args.args[0]
        self.assertEqual(
            history,
            [
                {"role": "user", "content": "Earlier question"},
                {"role": "user", "content": "Follow-up"},
            ],
        )

    def test_foreign_session_cannot_be_used_or_read(self):
        session_id = str(uuid4())
        self.db.add(ChatSession(session_id=session_id, user_id=self.other_user.id))
        self.db.commit()

        post_status, _ = self.request(
            "POST",
            "/api/chat",
            {"message": "Hello", "session_id": session_id},
        )
        history_status, _ = self.request(
            "GET",
            f"/api/chat/history/{session_id}",
        )

        self.assertEqual(post_status, 403)
        self.assertEqual(history_status, 403)

    def test_unknown_session_returns_not_found(self):
        response_status, _ = self.request(
            "GET",
            f"/api/chat/history/{uuid4()}",
        )
        self.assertEqual(response_status, 404)

    def test_user_id_in_request_is_rejected(self):
        response_status, _ = self.request(
            "POST",
            "/api/chat",
            {"message": "Hello", "user_id": self.other_user.id},
        )
        self.assertEqual(response_status, 422)

    def test_customer_order_tool_never_returns_another_users_order(self):
        order_owned_by_user = self.add_order(self.user)
        order_owned_by_other = self.add_order(self.other_user)

        with patch(
            "app.routes.chat.generate_assistant_reply",
            return_value="I could not find that order on your account.",
        ) as generate:
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": f"What is the status of order {order_owned_by_other.id}?"},
            )

        self.assertEqual(response_status, 200)
        context = generate.call_args.kwargs["customer_context"]["account_data"][0]
        self.assertEqual(context["requested_order_id"], order_owned_by_other.id)
        self.assertEqual(context["orders"], [])
        self.assertNotIn("Private test address", str(context))

        self.active_user = self.other_user
        with patch(
            "app.routes.chat.generate_assistant_reply",
            return_value="Your order is shipped.",
        ) as generate:
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": f"What is the status of order {order_owned_by_other.id}?"},
            )

        self.assertEqual(response_status, 200)
        context = generate.call_args.kwargs["customer_context"]["account_data"][0]
        self.assertEqual(
            [order["id"] for order in context["orders"]],
            [order_owned_by_other.id],
        )
        self.assertNotIn("shipping_address", context["orders"][0])
        self.assertNotIn("Private test address", str(context))
        self.assertEqual(order_owned_by_user.user_id, self.user.id)

    def test_cart_and_wishlist_chat_reads_do_not_create_records(self):
        with patch(
            "app.routes.chat.generate_assistant_reply",
            return_value="Your cart and wishlist are empty.",
        ):
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": "What is in my cart and wishlist?"},
            )

        self.assertEqual(response_status, 200)
        self.assertEqual(self.db.query(Cart).count(), 0)
        self.assertEqual(self.db.query(Wishlist).count(), 0)

    def test_chat_requires_authentication(self):
        self.app.dependency_overrides.pop(get_current_user)

        response_status, response = self.request(
            "POST",
            "/api/chat",
            {"message": "Hello"},
        )

        self.assertEqual(response_status, 401)
        self.assertEqual(response["detail"], "Authentication required")

    def test_credentials_in_message_are_rejected_without_provider_call(self):
        with patch("app.routes.chat.generate_assistant_reply") as generate:
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": "APP_API_KEY=not-a-real-key"},
            )

        self.assertEqual(response_status, 400)
        generate.assert_not_called()
        self.assertIsNone(self.db.get(ChatRateLimit, self.user.id))

    def test_rate_limit_blocks_without_calling_provider(self):
        self.db.add(
            ChatRateLimit(
                user_id=self.user.id,
                window_started_at=datetime.now(timezone.utc),
                request_count=10,
            )
        )
        self.db.commit()

        with patch("app.routes.chat.generate_assistant_reply") as generate:
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": "Rate limit test"},
            )

        self.assertEqual(response_status, 429)
        generate.assert_not_called()

    def test_provider_failure_does_not_save_unanswered_message(self):
        with patch(
            "app.routes.chat.generate_assistant_reply",
            side_effect=ChatServiceError(503, "Provider unavailable."),
        ):
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": "Hello"},
            )

        self.assertEqual(response_status, 503)
        self.assertEqual(self.db.query(ChatSession).count(), 0)
        self.assertEqual(self.db.query(ChatMessage).count(), 0)

    def test_provider_rate_limit_returns_429_without_saving_chat(self):
        with patch(
            "app.routes.chat.generate_assistant_reply",
            side_effect=ChatServiceError(
                429,
                "The chat service is temporarily rate-limited.",
            ),
        ):
            response_status, response = self.request(
                "POST",
                "/api/chat",
                {"message": "Hello"},
            )

        self.assertEqual(response_status, 429)
        self.assertEqual(
            response["detail"],
            "The chat service is temporarily rate-limited.",
        )
        self.assertEqual(self.db.query(ChatSession).count(), 0)
        self.assertEqual(self.db.query(ChatMessage).count(), 0)

    def test_provider_retry_after_is_returned_to_chat_client(self):
        with patch(
            "app.routes.chat.generate_assistant_reply",
            side_effect=ChatServiceError(
                429,
                "The chat service is temporarily rate-limited.",
                {"Retry-After": "60"},
            ),
        ):
            response_status, response, headers = self.request(
                "POST",
                "/api/chat",
                {"message": "Hello"},
                include_headers=True,
            )

        self.assertEqual(response_status, 429)
        self.assertEqual(headers["retry-after"], "60")
        self.assertEqual(
            response["detail"],
            "The chat service is temporarily rate-limited.",
        )
        self.assertEqual(self.db.query(ChatSession).count(), 0)
        self.assertEqual(self.db.query(ChatMessage).count(), 0)


if __name__ == "__main__":
    unittest.main()
