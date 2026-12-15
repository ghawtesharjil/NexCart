from datetime import datetime, timedelta, timezone
import unittest
from uuid import uuid4

import jwt
from fastapi import HTTPException, Request, Response
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import security
from app.core.security import ACCESS_TOKEN_COOKIE_NAME
from app.core.dependencies import (
    get_approved_vendor,
    get_current_user,
    get_product_manager,
    require_roles,
)
from app.database import Base
from app.models import User
from app.routes import admin as admin_routes
from app.routes import auth as auth_routes
from app.routes import vendors as vendor_routes
from app.schemas import (
    UserLogin,
    UserRegister,
    VendorProfileCreate,
    VendorProfileUpdate,
)


class AuthVendorRegressionTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.admin = self.add_user("admin")

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_user(
        self,
        role: str,
        *,
        vendor_status: str | None = None,
        is_active: bool = True,
        password: str = "correct horse battery",
    ) -> User:
        user = User(
            full_name=f"Regression {role}",
            email=f"{role}-{uuid4().hex}@example.com",
            hashed_password=security.hash_password(password),
            role=role,
            is_active=is_active,
            vendor_status=vendor_status,
        )
        self.session.add(user)
        self.session.commit()
        self.session.refresh(user)
        return user

    @staticmethod
    def request_with_auth_cookie(token: str | None = None) -> Request:
        headers = []
        if token is not None:
            headers.append(
                (
                    b"cookie",
                    f"{ACCESS_TOKEN_COOKIE_NAME}={token}".encode("ascii"),
                )
            )
        return Request(
            {
                "type": "http",
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/auth/me",
                "query_string": b"",
                "headers": headers,
                "server": ("testserver", 80),
                "client": ("127.0.0.1", 1),
            }
        )

    def test_customer_and_vendor_registration_login_and_me(self):
        customer = auth_routes.register_user(
            UserRegister(
                full_name="  Customer Test  ",
                email="CUSTOMER@example.com",
                password="customer-password",
            ),
            self.session,
        )
        self.assertEqual(customer.full_name, "Customer Test")
        self.assertEqual(customer.email, "customer@example.com")
        self.assertIsNone(customer.vendor_status)
        self.assertNotEqual(customer.hashed_password, "customer-password")

        vendor = auth_routes.register_user(
            UserRegister(
                full_name="Vendor Test",
                email="vendor@example.com",
                password="vendor-password",
                role="vendor",
            ),
            self.session,
        )
        self.assertEqual(vendor.vendor_status, "pending")
        with self.assertRaises(HTTPException) as pending_vendor:
            get_approved_vendor(vendor)
        self.assertEqual(pending_vendor.exception.status_code, 403)
        with self.assertRaises(HTTPException):
            get_product_manager(vendor)

        login_response = Response()
        profile_from_login = auth_routes.login_user(
            UserLogin(email=customer.email, password="customer-password"),
            login_response,
            self.request_with_auth_cookie(),
            self.session,
        )
        auth_cookie = next(
            value.decode("latin1").split(";", 1)[0].split("=", 1)[1]
            for key, value in login_response.raw_headers
            if key.lower() == b"set-cookie"
            and value.startswith(f"{ACCESS_TOKEN_COOKIE_NAME}=".encode("ascii"))
        )
        authenticated_user = get_current_user(
            self.request_with_auth_cookie(auth_cookie),
            self.session,
        )
        profile = auth_routes.get_my_profile(authenticated_user)
        self.assertEqual(profile_from_login.id, customer.id)
        self.assertEqual(profile.id, customer.id)
        self.assertEqual(
            security.decode_access_token(auth_cookie)["sub"],
            str(customer.id),
        )

        admin_login_response = Response()
        admin_profile = auth_routes.login_user(
            UserLogin(
                email=self.admin.email,
                password="correct horse battery",
            ),
            admin_login_response,
            self.request_with_auth_cookie(),
            self.session,
        )
        self.assertEqual(admin_profile.role, "admin")

    def test_duplicate_registration_invalid_login_and_role_escalation_fail(self):
        auth_routes.register_user(
            UserRegister(
                full_name="Original",
                email="Duplicate@example.com",
                password="original-password",
            ),
            self.session,
        )
        with self.assertRaises(HTTPException) as duplicate:
            auth_routes.register_user(
                UserRegister(
                    full_name="Duplicate",
                    email="duplicate@example.com",
                    password="another-password",
                ),
                self.session,
            )
        self.assertEqual(duplicate.exception.status_code, 409)

        with self.assertRaises(HTTPException) as invalid_login:
            auth_routes.login_user(
                UserLogin(
                    email="duplicate@example.com",
                    password="wrong-password",
                ),
                Response(),
                self.request_with_auth_cookie(),
                self.session,
            )
        self.assertEqual(invalid_login.exception.status_code, 401)

        with self.assertRaises(ValueError):
            UserRegister(
                full_name="Admin",
                email="attacker@example.com",
                password="long-enough-password",
                role="admin",
            )

    def test_registration_name_matches_database_length_and_nonblank_rules(self):
        accepted = UserRegister(
            full_name="N" * 150,
            email="bounded@example.com",
            password="long-enough-password",
        )
        self.assertEqual(len(accepted.full_name), 150)

        for full_name in ("N" * 151, "   "):
            with self.subTest(full_name_length=len(full_name)):
                with self.assertRaises(ValueError):
                    UserRegister(
                        full_name=full_name,
                        email="bounded@example.com",
                        password="long-enough-password",
                    )

    def test_vendor_profile_updates_reject_null_for_required_columns(self):
        for field in ("business_name", "contact_phone", "business_address"):
            with self.subTest(field=field):
                with self.assertRaises(ValueError):
                    VendorProfileUpdate(**{field: None})

        self.assertIsNone(
            VendorProfileUpdate(business_description=None).business_description
        )

    def test_expired_tokens_inactive_users_and_role_guards_are_rejected(self):
        user = self.add_user("customer")
        expired_token = jwt.encode(
            {
                "sub": str(user.id),
                "exp": datetime.now(timezone.utc) - timedelta(seconds=1),
            },
            security.SECRET_KEY,
            algorithm=security.ALGORITHM,
        )
        with self.assertRaises(HTTPException) as expired:
            get_current_user(
                self.request_with_auth_cookie(expired_token),
                self.session,
            )
        self.assertEqual(expired.exception.status_code, 401)

        inactive_user = self.add_user("customer", is_active=False)
        token = security.create_access_token({"sub": str(inactive_user.id)})
        with self.assertRaises(HTTPException) as inactive:
            get_current_user(
                self.request_with_auth_cookie(token),
                self.session,
            )
        self.assertEqual(inactive.exception.status_code, 403)

        admin_only = require_roles("admin")
        for role in ("customer", "vendor"):
            with self.subTest(role=role):
                with self.assertRaises(HTTPException) as denied:
                    admin_only(self.add_user(role, vendor_status="approved"))
                self.assertEqual(denied.exception.status_code, 403)

    def test_admin_vendor_approval_requires_profile_and_enables_access(self):
        pending_vendor = self.add_user("vendor", vendor_status="pending")
        with self.assertRaises(HTTPException) as missing_profile:
            admin_routes.approve_vendor(
                pending_vendor.id,
                self.session,
                self.admin,
            )
        self.assertEqual(missing_profile.exception.status_code, 400)

        vendor_routes.create_vendor_profile(
            VendorProfileCreate(
                business_name="Test Vendor Store",
                contact_phone="+911234567890",
                business_address="1 Regression Road",
            ),
            self.session,
            pending_vendor,
        )
        approved = admin_routes.approve_vendor(
            pending_vendor.id,
            self.session,
            self.admin,
        )
        self.assertEqual(approved.vendor_status, "approved")
        self.assertEqual(get_approved_vendor(approved).id, pending_vendor.id)

        rejected = admin_routes.reject_vendor(
            pending_vendor.id,
            self.session,
            self.admin,
        )
        self.assertEqual(rejected.vendor_status, "rejected")
        with self.assertRaises(HTTPException) as rejected_vendor:
            get_approved_vendor(rejected)
        self.assertEqual(rejected_vendor.exception.status_code, 403)

        reapproved = admin_routes.approve_vendor(
            pending_vendor.id,
            self.session,
            self.admin,
        )
        self.assertEqual(reapproved.vendor_status, "approved")
        self.assertEqual(get_approved_vendor(reapproved).id, pending_vendor.id)

    def test_admin_routes_are_guarded_by_admin_dependency(self):
        for route in admin_routes.router.routes:
            dependency_calls = {
                dependency.call for dependency in route.dependant.dependencies
            }
            self.assertIn(
                admin_routes.get_current_admin,
                dependency_calls,
                route.path,
            )
