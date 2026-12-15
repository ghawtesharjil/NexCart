import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import jwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import security
from app.core.csrf import (
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    CSRFMiddleware,
)
from app.core.security import ACCESS_TOKEN_COOKIE_NAME
from app.database import Base, get_db
from app.models import User
from app.routes.auth import router as auth_router


class AuthCookieSessionTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.user = User(
            full_name="Cookie Session Test",
            email=f"cookie-{uuid4().hex}@example.com",
            hashed_password=security.hash_password("correct horse battery"),
            role="customer",
            is_active=True,
        )
        self.session.add(self.user)
        self.session.commit()
        self.session.refresh(self.user)

        app = FastAPI()
        app.add_middleware(CSRFMiddleware)
        app.include_router(auth_router)
        app.dependency_overrides[get_db] = lambda: self.session

        @app.post("/payments/webhooks/razorpay")
        def razorpay_webhook():
            return {"received": True}

        self.app = app

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def test_login_openapi_documents_required_csrf_header(self):
        operation = self.app.openapi()["paths"]["/auth/login"]["post"]
        csrf_parameter = next(
            parameter
            for parameter in operation["parameters"]
            if parameter["name"] == CSRF_HEADER_NAME
        )

        self.assertEqual(csrf_parameter["in"], "header")
        self.assertTrue(csrf_parameter["required"])
        self.assertIn("/auth/csrf", operation["description"])

    def test_login_sets_http_only_cookie_and_cookie_authenticates_profile(self):
        with patch.dict(os.environ, {"APP_ENV": "test"}), TestClient(self.app) as client:
            csrf_response = client.get("/auth/csrf")
            self.assertEqual(csrf_response.status_code, 200)
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            self.assertTrue(csrf_token)

            response = client.post(
                "/auth/login",
                json={
                    "email": self.user.email,
                    "password": "correct horse battery",
                },
                headers={CSRF_HEADER_NAME: csrf_token},
            )

            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["role"], "customer")
            self.assertNotIn("access_token", response.json())
            cookie_headers = response.headers.get_list("set-cookie")
            access_cookie = next(
                header
                for header in cookie_headers
                if header.startswith(f"{ACCESS_TOKEN_COOKIE_NAME}=")
            )
            csrf_cookie = next(
                header
                for header in cookie_headers
                if header.startswith(f"{CSRF_COOKIE_NAME}=")
            )
            self.assertIn("HttpOnly", access_cookie)
            self.assertIn("SameSite=lax", access_cookie)
            self.assertIn("Path=/", access_cookie)
            self.assertNotIn("HttpOnly", csrf_cookie)

            profile_response = client.get("/auth/me")
            self.assertEqual(profile_response.status_code, 200)
            self.assertEqual(profile_response.json()["id"], self.user.id)

    def test_expired_cookie_is_unauthorized_and_logout_clears_cookies(self):
        expired_token = jwt.encode(
            {
                "sub": str(self.user.id),
                "role": self.user.role,
                "exp": datetime.now(timezone.utc) - timedelta(seconds=1),
            },
            security.SECRET_KEY,
            algorithm=security.ALGORITHM,
        )
        with patch.dict(os.environ, {"APP_ENV": "test"}), TestClient(self.app) as client:
            client.cookies.set(ACCESS_TOKEN_COOKIE_NAME, expired_token)
            self.assertEqual(client.get("/auth/me").status_code, 401)
            client.cookies.delete(ACCESS_TOKEN_COOKIE_NAME)

            client.get("/auth/csrf")
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            login = client.post(
                "/auth/login",
                json={
                    "email": self.user.email,
                    "password": "correct horse battery",
                },
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            self.assertEqual(login.status_code, 200)
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            logout = client.post(
                "/auth/logout",
                headers={CSRF_HEADER_NAME: csrf_token},
            )

            self.assertEqual(logout.status_code, 204)
            deleted_cookies = "\n".join(logout.headers.get_list("set-cookie"))
            self.assertIn(f"{ACCESS_TOKEN_COOKIE_NAME}=", deleted_cookies)
            self.assertIn(f"{CSRF_COOKIE_NAME}=", deleted_cookies)
            self.assertIn("Max-Age=0", deleted_cookies)
            self.assertEqual(client.get("/auth/me").status_code, 401)

    def test_state_changes_require_signed_double_submit_csrf(self):
        with patch.dict(os.environ, {"APP_ENV": "test"}), TestClient(self.app) as client:
            missing = client.post(
                "/auth/login",
                json={
                    "email": self.user.email,
                    "password": "correct horse battery",
                },
            )
            self.assertEqual(missing.status_code, 403)

            client.get("/auth/csrf")
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            invalid = client.post(
                "/auth/login",
                json={
                    "email": self.user.email,
                    "password": "correct horse battery",
                },
                headers={CSRF_HEADER_NAME: f"{csrf_token}tampered"},
            )
            self.assertEqual(invalid.status_code, 403)

            webhook = client.post("/payments/webhooks/razorpay")
            self.assertEqual(webhook.status_code, 200)

    def test_customer_can_update_name_with_csrf_but_not_role_or_email(self):
        with patch.dict(os.environ, {"APP_ENV": "test"}), TestClient(self.app) as client:
            client.get("/auth/csrf")
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            login = client.post(
                "/auth/login",
                json={
                    "email": self.user.email,
                    "password": "correct horse battery",
                },
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            self.assertEqual(login.status_code, 200)

            missing_csrf = client.patch(
                "/auth/me",
                json={"full_name": "Updated Customer"},
            )
            self.assertEqual(missing_csrf.status_code, 403)

            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            updated = client.patch(
                "/auth/me",
                json={"full_name": "  Updated Customer  "},
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            self.assertEqual(updated.status_code, 200)
            self.assertEqual(updated.json()["full_name"], "Updated Customer")
            self.assertEqual(updated.json()["email"], self.user.email)
            self.assertEqual(updated.json()["role"], "customer")

            saved_user = self.session.get(User, self.user.id)
            self.assertEqual(saved_user.full_name, "Updated Customer")

    def test_profile_update_rejects_invalid_fields_and_non_customers(self):
        with patch.dict(os.environ, {"APP_ENV": "test"}), TestClient(self.app) as client:
            client.get("/auth/csrf")
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)
            unauthorized = client.patch(
                "/auth/me",
                json={"full_name": "Unauthenticated"},
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            self.assertEqual(unauthorized.status_code, 401)

            client.post(
                "/auth/login",
                json={
                    "email": self.user.email,
                    "password": "correct horse battery",
                },
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            csrf_token = client.cookies.get(CSRF_COOKIE_NAME)

            blank_name = client.patch(
                "/auth/me",
                json={"full_name": "  "},
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            self.assertEqual(blank_name.status_code, 422)

            invalid_field = client.patch(
                "/auth/me",
                json={"full_name": "Allowed Name", "role": "admin"},
                headers={CSRF_HEADER_NAME: csrf_token},
            )
            self.assertEqual(invalid_field.status_code, 422)

            vendor = User(
                full_name="Vendor",
                email=f"vendor-{uuid4().hex}@example.com",
                hashed_password=security.hash_password("correct horse battery"),
                role="vendor",
                is_active=True,
                vendor_status="pending",
            )
            self.session.add(vendor)
            self.session.commit()
            with TestClient(self.app) as vendor_client:
                vendor_client.get("/auth/csrf")
                vendor_csrf = vendor_client.cookies.get(CSRF_COOKIE_NAME)
                vendor_client.cookies.set(
                    ACCESS_TOKEN_COOKIE_NAME,
                    security.create_access_token({"sub": str(vendor.id)}),
                )
                forbidden = vendor_client.patch(
                    "/auth/me",
                    json={"full_name": "Vendor Updated"},
                    headers={CSRF_HEADER_NAME: vendor_csrf},
                )
            self.assertEqual(forbidden.status_code, 403)

    def test_production_cookies_are_secure(self):
        with patch.dict(os.environ, {"APP_ENV": "production"}), TestClient(self.app) as client:
            response = client.get("/auth/csrf")
            self.assertEqual(response.status_code, 200)
            csrf_cookie = next(
                header
                for header in response.headers.get_list("set-cookie")
                if header.startswith(f"{CSRF_COOKIE_NAME}=")
            )
            self.assertIn("Secure", csrf_cookie)
