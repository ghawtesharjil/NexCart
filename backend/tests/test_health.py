import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.routes import health


class HealthRouteTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(health.router)
        self.client = TestClient(app)

    def test_health_is_a_fast_database_free_liveness_check(self):
        with patch.object(health.engine, "connect") as connect:
            response = self.client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "Healthy"})
        connect.assert_not_called()

    def test_ready_returns_200_when_database_query_succeeds(self):
        connection = MagicMock()
        connection.dialect.name = "postgresql"
        connect_context = MagicMock()
        connect_context.__enter__.return_value = connection
        with patch.object(
            health.engine,
            "connect",
            return_value=connect_context,
        ):
            response = self.client.get("/ready")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"status": "Ready", "dependency": "database"},
        )
        self.assertEqual(
            [
                str(call.args[0])
                for call in connection.execute.call_args_list
            ],
            [
                "SET LOCAL statement_timeout = '3000ms'",
                "SELECT 1",
            ],
        )

    def test_ready_returns_safe_503_when_database_check_fails(self):
        internal_error = (
            "postgresql://commerce_user:secret@db.internal/orders "
            "Traceback (most recent call last)"
        )
        connection = MagicMock()
        connection.dialect.name = "sqlite"
        connection.execute.side_effect = OperationalError(
            "SELECT 1",
            None,
            RuntimeError(internal_error),
        )
        connect_context = MagicMock()
        connect_context.__enter__.return_value = connection
        with patch.object(
            health.engine,
            "connect",
            return_value=connect_context,
        ):
            response = self.client.get("/ready")

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json(),
            {"status": "Not Ready", "dependency": "database"},
        )
        self.assertNotIn("secret", response.text)
        self.assertNotIn("db.internal", response.text)
        self.assertNotIn("Traceback", response.text)
