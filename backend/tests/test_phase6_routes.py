import unittest
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, status
from pydantic import ValidationError

from app.core.dependencies import (
    get_current_admin,
    get_current_customer,
    require_roles,
)
from app.models import User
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
