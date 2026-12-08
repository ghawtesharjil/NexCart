from decimal import Decimal
import unittest
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.models import Product, User, Wishlist, WishlistItem
from app.services import wishlist_service


class WishlistServiceTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.customer = self.add_user("customer")
        self.other_customer = self.add_user("customer")
        self.vendor = self.add_user("vendor", vendor_status="approved")
        self.pending_vendor = self.add_user("vendor", vendor_status="pending")
        self.product = self.add_product(self.vendor, "Visible product")
        self.hidden_product = self.add_product(
            self.pending_vendor,
            "Unapproved product",
        )

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_user(
        self,
        role: str,
        *,
        vendor_status: str | None = None,
        active: bool = True,
    ) -> User:
        user = User(
            full_name=f"Wishlist {role}",
            email=f"{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=active,
            vendor_status=vendor_status,
        )
        self.session.add(user)
        self.session.commit()
        self.session.refresh(user)
        return user

    def add_product(self, vendor: User, name: str) -> Product:
        product = Product(
            name=name,
            category="Test",
            price=Decimal("10.00"),
            stock=2,
            vendor_id=vendor.id,
        )
        self.session.add(product)
        self.session.commit()
        self.session.refresh(product)
        return product

    def default_wishlist(self) -> dict:
        return wishlist_service.list_customer_wishlists(
            self.session,
            self.customer,
        )[0]

    def test_default_wishlist_is_created_once_and_customer_scoped(self):
        first = wishlist_service.list_customer_wishlists(
            self.session,
            self.customer,
        )
        second = wishlist_service.list_customer_wishlists(
            self.session,
            self.customer,
        )

        self.assertEqual(len(first), 1)
        self.assertEqual(first[0]["id"], second[0]["id"])
        self.assertTrue(first[0]["is_default"])
        self.assertEqual(first[0]["name"], "My Wishlist")
        self.assertEqual(
            self.session.query(Wishlist)
            .filter(Wishlist.user_id == self.customer.id)
            .count(),
            1,
        )
        self.assertNotEqual(
            self.default_wishlist()["id"],
            wishlist_service.list_customer_wishlists(
                self.session,
                self.other_customer,
            )[0]["id"],
        )

    def test_vendor_cannot_use_customer_wishlist_service(self):
        with self.assertRaises(HTTPException) as error:
            wishlist_service.list_customer_wishlists(
                self.session,
                self.vendor,
            )

        self.assertEqual(error.exception.status_code, 403)

    def test_wishlist_ownership_is_not_disclosed(self):
        wishlist = self.default_wishlist()

        with self.assertRaises(HTTPException) as error:
            wishlist_service.get_customer_wishlist(
                self.session,
                self.other_customer,
                wishlist["id"],
            )

        self.assertEqual(error.exception.status_code, 404)

    def test_add_is_idempotent_and_rejects_non_public_products(self):
        wishlist = self.default_wishlist()
        first = wishlist_service.add_customer_wishlist_item(
            self.session,
            self.customer,
            wishlist["id"],
            self.product.id,
        )
        duplicate = wishlist_service.add_customer_wishlist_item(
            self.session,
            self.customer,
            wishlist["id"],
            self.product.id,
        )

        self.assertEqual(first["total"], 1)
        self.assertEqual(duplicate["total"], 1)
        self.assertTrue(duplicate["items"][0]["is_available"])

        with self.assertRaises(HTTPException) as error:
            wishlist_service.add_customer_wishlist_item(
                self.session,
                self.customer,
                wishlist["id"],
                self.hidden_product.id,
            )
        self.assertEqual(error.exception.status_code, 404)

    def test_guest_merge_deduplicates_and_reports_unavailable_ids(self):
        result = wishlist_service.merge_customer_guest_wishlist(
            self.session,
            self.customer,
            [
                self.product.id,
                self.product.id,
                self.hidden_product.id,
                999999,
            ],
        )
        repeated = wishlist_service.merge_customer_guest_wishlist(
            self.session,
            self.customer,
            [self.product.id, self.hidden_product.id, 999999],
        )

        self.assertEqual(result["accepted_product_ids"], [self.product.id])
        self.assertEqual(
            result["unavailable_product_ids"],
            [self.hidden_product.id, 999999],
        )
        self.assertEqual(result["wishlist"]["total"], 1)
        self.assertEqual(repeated["wishlist"]["total"], 1)

    def test_read_hides_product_details_after_vendor_becomes_ineligible(self):
        wishlist = self.default_wishlist()
        wishlist_service.add_customer_wishlist_item(
            self.session,
            self.customer,
            wishlist["id"],
            self.product.id,
        )
        self.vendor.is_active = False
        self.session.commit()

        detail = wishlist_service.get_customer_wishlist(
            self.session,
            self.customer,
            wishlist["id"],
        )

        self.assertEqual(detail["items"][0]["product_id"], self.product.id)
        self.assertFalse(detail["items"][0]["is_available"])
        self.assertIsNone(detail["items"][0]["product"])

    def test_create_rename_move_and_remove_lists_and_items(self):
        default = self.default_wishlist()
        second = wishlist_service.create_customer_wishlist(
            self.session,
            self.customer,
            "Weekend ideas",
        )
        renamed = wishlist_service.rename_customer_wishlist(
            self.session,
            self.customer,
            second["id"],
            "Gift ideas",
        )
        self.assertEqual(renamed["name"], "Gift ideas")

        with self.assertRaises(HTTPException) as duplicate_name:
            wishlist_service.create_customer_wishlist(
                self.session,
                self.customer,
                "MY WISHLIST",
            )
        self.assertEqual(duplicate_name.exception.status_code, 409)

        wishlist_service.add_customer_wishlist_item(
            self.session,
            self.customer,
            default["id"],
            self.product.id,
        )
        wishlist_service.add_customer_wishlist_item(
            self.session,
            self.customer,
            second["id"],
            self.product.id,
        )
        moved = wishlist_service.move_customer_wishlist_item(
            self.session,
            self.customer,
            default["id"],
            self.product.id,
            second["id"],
        )
        self.assertEqual(moved["total"], 1)
        self.assertEqual(moved["product_ids"], [self.product.id])
        self.assertEqual(
            wishlist_service.get_customer_wishlist(
                self.session,
                self.customer,
                default["id"],
            )["total"],
            0,
        )

        with self.assertRaises(HTTPException) as default_delete:
            wishlist_service.delete_customer_wishlist(
                self.session,
                self.customer,
                default["id"],
            )
        self.assertEqual(default_delete.exception.status_code, 409)

        wishlist_service.remove_customer_wishlist_item(
            self.session,
            self.customer,
            second["id"],
            self.product.id,
        )
        wishlist_service.delete_customer_wishlist(
            self.session,
            self.customer,
            second["id"],
        )
        self.assertEqual(
            self.session.query(WishlistItem)
            .filter(WishlistItem.wishlist_id == second["id"])
            .count(),
            0,
        )

    def test_database_enforces_one_default_wishlist_per_customer(self):
        first = self.default_wishlist()
        self.session.add(
            Wishlist(
                user_id=self.customer.id,
                name="Another default",
                is_default=True,
            )
        )

        with self.assertRaises(IntegrityError):
            self.session.commit()

        self.session.rollback()
        self.assertTrue(first["is_default"])

    def test_product_deletion_cascades_wishlist_items(self):
        wishlist = self.default_wishlist()
        wishlist_service.add_customer_wishlist_item(
            self.session,
            self.customer,
            wishlist["id"],
            self.product.id,
        )

        self.session.delete(self.product)
        self.session.commit()

        self.assertEqual(
            self.session.query(WishlistItem)
            .filter(WishlistItem.product_id == self.product.id)
            .count(),
            0,
        )
