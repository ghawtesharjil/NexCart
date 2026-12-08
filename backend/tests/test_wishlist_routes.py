import unittest

from fastapi import FastAPI, HTTPException
from pydantic import ValidationError

from app.core.dependencies import get_current_customer, require_roles
from app.models import User
from app.routes.wishlists import router
from app.schemas import WishlistMergeRequest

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
