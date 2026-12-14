import unittest
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException, status
from pydantic import ValidationError
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.schema import CreateTable

from app.core.dependencies import (
    get_current_admin,
    get_current_customer,
    require_roles,
)
from app.models import Coupon, Order, User
from app.routes import coupons, notifications, returns, reviews
from app.schemas import (
    CouponCreate,
    ProductReviewCreate,
    ProductReviewUpdate,
    ReturnRequestDecision,
)

app = FastAPI()
app.include_router(reviews.public_router)
app.include_router(reviews.router)
app.include_router(coupons.router)
app.include_router(returns.router)
app.include_router(notifications.router)


class Phase6RouteContractTests(unittest.TestCase):
    def test_targeted_coupon_repair_is_additive_and_fails_closed(self):
        migration_path = (
            Path(__file__).resolve().parents[1]
            / "migrations"
            / "2026_12_14_repair_phase6_coupon_schema.sql"
        )
        migration = migration_path.read_text(encoding="utf-8")

        self.assertIn(
            "coupon_redemptions.status is absent but % rows exist",
            migration,
        )
        self.assertIn(
            "ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'reserved'",
            migration,
        )
        self.assertIn(
            "ADD CONSTRAINT ck_orders_subtotal_discount_nonnegative",
            migration,
        )
        self.assertIn(
            "ADD CONSTRAINT ck_coupon_redemptions_status",
            migration,
        )
        self.assertIn("ACCESS EXCLUSIVE MODE", migration)
        self.assertIn("VALIDATE CONSTRAINT", migration)
        self.assertNotIn("UPDATE PUBLIC.", migration.upper())
        self.assertNotIn("DELETE FROM PUBLIC.", migration.upper())
        self.assertNotIn("DROP TABLE", migration.upper())

    def test_reconciliation_migration_static_safety_contract(self):
        migration_path = (
            Path(__file__).resolve().parents[1]
            / "migrations"
            / "2026_12_08_reconcile_phase5_phase6_schema.sql"
        )
        migration = migration_path.read_text(encoding="utf-8")

        self.assertIn("COUNT(*) FROM public.orders", migration)
        self.assertIn("NOT BETWEEN 1 AND 19", migration)
        self.assertIn("COUNT(DISTINCT id)", migration)
        self.assertIn("generate_series(1, 19)", migration)
        self.assertIn("condeferred", migration)
        self.assertIn("nexcart_constraint_foreign_columns", migration)
        self.assertIn("ix_coupon_redemptions_coupon_user", migration)
        self.assertIn("ix_return_requests_status_created", migration)
        self.assertIn("payment_refund_id", migration)
        self.assertIn("pg_get_serial_sequence", migration)
        self.assertIn("uq_coupons_code_ci", migration)
        self.assertIn("ANYARRAY", migration)
        self.assertIn("statusIN(", migration)
        self.assertIn("convalidated", migration)
        self.assertIn("condeferrable", migration)
        self.assertNotIn("coninitiallydeferred", migration)
        self.assertNotIn(
            "expr := lower(pg_get_expr",
            migration,
        )

    def test_coupon_regex_is_case_sensitive_after_normalization(self):
        coupon = CouponCreate.model_validate(
            {
                "code": "  summer-10 ",
                "discount_type": "percentage",
                "discount_value": "10.00",
                "starts_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        self.assertEqual(coupon.code, "SUMMER-10")

        coupon_checks = {
            constraint.name: str(constraint.sqltext)
            for constraint in Coupon.__table__.constraints
            if constraint.name
        }
        self.assertIn(
            "^",
            str(coupon_checks["ck_coupons_code_format"]),
        )
        self.assertIn(
            "[A-Z0-9]",
            str(coupon_checks["ck_coupons_code_format"]),
        )

    def test_coupon_and_order_database_checks_match_application_validation(self):
        order_checks = {
            constraint.name: str(constraint.sqltext)
            for constraint in Order.__table__.constraints
            if constraint.name
        }
        self.assertIn(
            "ck_orders_subtotal_discount_nonnegative",
            order_checks,
        )

        coupon_checks = {
            constraint.name: str(constraint.sqltext)
            for constraint in Coupon.__table__.constraints
            if constraint.name
        }
        self.assertIn("ck_coupons_code_format", coupon_checks)
        self.assertIn(
            "[A-Z0-9][A-Z0-9_-]",
            str(coupon_checks["ck_coupons_code_format"]),
        )

    def test_coupon_format_check_is_postgresql_only(self):
        postgres_ddl = str(
            CreateTable(Coupon.__table__).compile(
                dialect=postgresql.dialect()
            )
        )
        sqlite_ddl = str(
            CreateTable(Coupon.__table__).compile(
                dialect=sqlite.dialect()
            )
        )

        self.assertIn("ck_coupons_code_format", postgres_ddl)
        self.assertIn("code ~", postgres_ddl)
        self.assertNotIn("ck_coupons_code_format", sqlite_ddl)
        self.assertNotIn("code ~", sqlite_ddl)

    def test_coupon_schema_rejects_lowercase_invalid_characters_and_bad_lengths(self):
        valid = CouponCreate.model_validate(
            {
                "code": "  abc-12 ",
                "discount_type": "fixed",
                "discount_value": "10.00",
                "starts_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        self.assertEqual(valid.code, "ABC-12")

        base = {
            "discount_type": "fixed",
            "discount_value": "10.00",
            "starts_at": datetime.now(timezone.utc).isoformat(),
        }
        for invalid_code in ("ab", "ABC.DEF", "ABC*DEF", "A" * 33):
            with self.subTest(code=invalid_code):
                with self.assertRaises(ValidationError):
                    CouponCreate.model_validate(
                        {**base, "code": invalid_code}
                    )
    def test_customer_and_admin_routes_have_role_dependencies(self):
        guarded_routers = (
            reviews.router,
            coupons.router,
            returns.router,
            notifications.router,
        )
        for router in guarded_routers:
            for route in router.routes:
                dependencies = {
                    dependency.call
                    for dependency in route.dependant.dependencies
                }
                expected = (
                    get_current_admin
                    if route.path.startswith("/admin/")
                    or route.path.startswith("/returns/admin/")
                    else get_current_customer
                )
                self.assertIn(expected, dependencies, route.path)

    def test_admin_guard_rejects_customer_and_vendor(self):
        admin_only = require_roles("admin")
        for role in ("customer", "vendor"):
            user = User(
                id=1,
                full_name="Phase 6 role test",
                email=f"{role}@example.test",
                hashed_password="test-hash",
                role=role,
                is_active=True,
            )
            with self.subTest(role=role):
                with self.assertRaises(HTTPException) as error:
                    admin_only(user)
                self.assertEqual(error.exception.status_code, 403)

    def test_coupon_schema_normalizes_and_validates_business_rules(self):
        coupon = CouponCreate.model_validate(
            {
                "code": "  summer-10 ",
                "discount_type": "percentage",
                "discount_value": "10.00",
                "minimum_subtotal": "100.00",
                "starts_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        self.assertEqual(coupon.code, "SUMMER-10")
        self.assertEqual(coupon.discount_value, 10)

        invalid = {
            "code": "FULL",
            "discount_type": "percentage",
            "discount_value": "101",
            "starts_at": datetime.now(timezone.utc).isoformat(),
        }
        with self.assertRaises(ValidationError):
            CouponCreate.model_validate(invalid)

        invalid["starts_at"] = datetime.now().isoformat()
        with self.assertRaises(ValidationError):
            CouponCreate.model_validate(invalid)

    def test_review_and_return_payloads_reject_invalid_values(self):
        review = ProductReviewCreate.model_validate(
            {
                "product_id": 1,
                "rating": 5,
                "body": "  Verified purchase  ",
            }
        )
        self.assertEqual(review.body, "Verified purchase")

        for payload in (
            {"product_id": 1, "rating": 6, "body": "Invalid rating"},
            {"product_id": 1, "rating": 4, "body": "   "},
        ):
            with self.subTest(payload=payload):
                with self.assertRaises(ValidationError):
                    ProductReviewCreate.model_validate(payload)

        with self.assertRaises(ValidationError):
            ProductReviewUpdate.model_validate({})
        with self.assertRaises(ValidationError):
            ReturnRequestDecision.model_validate({"decision": "reject"})

    def test_openapi_contains_phase6_customer_and_admin_contracts(self):
        paths = app.openapi()["paths"]
        expected_paths = (
            "/products/{product_id}/reviews",
            "/reviews",
            "/reviews/{review_id}",
            "/coupons/validate",
            "/admin/coupons",
            "/returns/",
            "/returns/my",
            "/returns/admin/all",
            "/notifications/my",
            "/notifications/read-all",
        )
        for path in expected_paths:
            with self.subTest(path=path):
                self.assertIn(path, paths)
