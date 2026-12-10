import asyncio
import json
import unittest
from datetime import datetime, timezone
from uuid import uuid4
from unittest.mock import patch

from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.chat_service import ChatServiceError
from app.core.dependencies import get_current_user
from app.database import Base, get_db
from app.models import ChatMessage, ChatRateLimit, ChatSession, User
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

    def request(self, method: str, path: str, body=None):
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
            return response_start["status"], json.loads(response_body)

        return asyncio.run(send_request())

    def test_post_creates_owned_session_and_persists_both_messages(self):
        with patch(
            "app.routes.chat.generate_reply",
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
            "app.routes.chat.generate_reply",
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

    def test_credentials_in_message_are_rejected_without_provider_call(self):
        with patch("app.routes.chat.generate_reply") as generate:
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": "GEMINI_API_KEY=not-a-real-key"},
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

        with patch("app.routes.chat.generate_reply") as generate:
            response_status, _ = self.request(
                "POST",
                "/api/chat",
                {"message": "Rate limit test"},
            )

        self.assertEqual(response_status, 429)
        generate.assert_not_called()

    def test_provider_failure_does_not_save_unanswered_message(self):
        with patch(
            "app.routes.chat.generate_reply",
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


if __name__ == "__main__":
    unittest.main()
