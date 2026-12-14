from io import BytesIO
import inspect
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException, Request, UploadFile
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.dependencies import (
    get_approved_vendor,
    get_current_user,
    get_current_vendor,
    require_roles,
)
from app.core.security import ACCESS_TOKEN_COOKIE_NAME
from app.core.product_image_storage import StoredProductImage
from app.database import Base
from app.models import Product, User
from app.routes.products import (
    remove_product_image_for_vendor,
    upload_product_image_for_vendor,
)
from app.schemas import ProductImageOperationResponse


def make_png() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (2, 2), color=(20, 120, 60)).save(
        buffer,
        format="PNG",
    )
    return buffer.getvalue()


class ProductImageRouteAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()

        self.customer = self.add_user("customer")
        self.pending_vendor = self.add_user("vendor", "pending")
        self.rejected_vendor = self.add_user("vendor", "rejected")
        self.inactive_vendor = self.add_user(
            "vendor",
            "approved",
            is_active=False,
        )
        self.owner = self.add_user("vendor", "approved")
        self.other_vendor = self.add_user("vendor", "approved")
        self.admin = self.add_user("admin")
        self.own_product = self.add_product(self.owner.id)
        self.other_product = self.add_product(
            self.other_vendor.id,
            image_public_id="nexcart/products/other-vendor-image",
            image_url="https://res.cloudinary.com/test/other-vendor-image.webp",
        )

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_user(
        self,
        role: str,
        vendor_status: str | None = None,
        *,
        is_active: bool = True,
    ) -> User:
        user = User(
            full_name=f"Test {role}",
            email=f"{role}-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=is_active,
            vendor_status=vendor_status,
        )
        self.session.add(user)
        self.session.commit()
        self.session.refresh(user)
        return user

    def add_product(
        self,
        vendor_id: int,
        *,
        image_public_id: str | None = None,
        image_url: str | None = None,
    ) -> Product:
        product = Product(
            name="Test product",
            description="Route authorization test product",
            price=10,
            stock=2,
            category="Test",
            vendor_id=vendor_id,
            image_public_id=image_public_id,
            image_url=image_url,
        )
        self.session.add(product)
        self.session.commit()
        self.session.refresh(product)
        return product

    def authorized_vendor(self, user_id: int) -> User:
        request = Request(
            {
                "type": "http",
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/products/my",
                "query_string": b"",
                "headers": [
                    (
                        b"cookie",
                        f"{ACCESS_TOKEN_COOKIE_NAME}=test-token".encode("ascii"),
                    )
                ],
                "server": ("testserver", 80),
                "client": ("127.0.0.1", 1),
            }
        )
        with patch(
            "app.core.dependencies.decode_access_token",
            return_value={"sub": str(user_id)},
        ):
            user = get_current_user(request, self.session)

        role_checked_user = require_roles("vendor")(user)
        vendor = get_current_vendor(role_checked_user)
        return get_approved_vendor(vendor)

    def upload_as(
        self,
        user_id: int,
        product_id: int,
        image_data: bytes | None = None,
    ):
        vendor = self.authorized_vendor(user_id)
        image_file = UploadFile(
            filename="test.png",
            file=BytesIO(image_data if image_data is not None else make_png()),
        )
        return upload_product_image_for_vendor(
            product_id,
            image_file,
            self.session,
            vendor,
        )

    def remove_as(self, user_id: int, product_id: int):
        vendor = self.authorized_vendor(user_id)
        return remove_product_image_for_vendor(
            product_id,
            self.session,
            vendor,
        )

    def assert_image_routes_require_approved_vendor(self):
        for endpoint in (
            upload_product_image_for_vendor,
            remove_product_image_for_vendor,
        ):
            dependency = inspect.signature(endpoint).parameters[
                "current_vendor"
            ].default.dependency
            self.assertIs(dependency, get_approved_vendor)

    def test_customer_pending_rejected_inactive_and_admin_are_denied(self):
        self.assert_image_routes_require_approved_vendor()
        denied_users = (
            self.customer,
            self.pending_vendor,
            self.rejected_vendor,
            self.inactive_vendor,
            self.admin,
        )

        with (
            patch("app.routes.products.validate_product_image") as validate,
            patch("app.routes.products.upload_product_image") as upload,
            patch(
                "app.routes.products.persist_product_image_replacement"
            ) as replace,
            patch(
                "app.routes.products.persist_product_image_removal"
            ) as remove,
            patch(
                "app.core.product_image_cleanup.delete_product_image"
            ) as delete,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.upload"
            ) as cloudinary_upload,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.destroy"
            ) as cloudinary_delete,
        ):
            for user in denied_users:
                for operation in (self.upload_as, self.remove_as):
                    with self.subTest(user=user.role, operation=operation.__name__):
                        with self.assertRaises(HTTPException) as context:
                            operation(user.id, self.own_product.id)
                        self.assertEqual(context.exception.status_code, 403)

            for storage_operation in (
                validate,
                upload,
                replace,
                remove,
                delete,
                cloudinary_upload,
                cloudinary_delete,
            ):
                storage_operation.assert_not_called()

    def test_approved_vendor_can_upload_to_own_product(self):
        image_data = make_png()
        stored_image = StoredProductImage(
            url="https://res.cloudinary.com/test/own-product.webp",
            public_id="nexcart/products/own-product",
        )

        with (
            patch(
                "app.routes.products.upload_product_image",
                return_value=stored_image,
            ) as upload,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.upload"
            ) as cloudinary_upload,
        ):
            result = self.upload_as(
                self.owner.id,
                self.own_product.id,
                image_data,
            )

        response = ProductImageOperationResponse.model_validate(result)
        stored_product = self.session.get(Product, self.own_product.id)
        self.assertEqual(response.product.image_url, stored_image.url)
        self.assertEqual(stored_product.image_public_id, stored_image.public_id)
        upload.assert_called_once_with(image_data)
        cloudinary_upload.assert_not_called()

    def test_approved_vendor_cannot_upload_to_another_vendors_product(self):
        with (
            patch("app.routes.products.validate_product_image") as validate,
            patch("app.routes.products.upload_product_image") as upload,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.upload"
            ) as cloudinary_upload,
        ):
            with self.assertRaises(HTTPException) as context:
                self.upload_as(self.owner.id, self.other_product.id)

        self.assertEqual(context.exception.status_code, 403)
        validate.assert_not_called()
        upload.assert_not_called()
        cloudinary_upload.assert_not_called()

    def test_approved_vendor_cannot_remove_another_vendors_image(self):
        with (
            patch(
                "app.routes.products.persist_product_image_removal"
            ) as remove,
            patch(
                "app.core.product_image_cleanup.delete_product_image"
            ) as delete,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.destroy"
            ) as cloudinary_delete,
        ):
            with self.assertRaises(HTTPException) as context:
                self.remove_as(self.owner.id, self.other_product.id)

        self.assertEqual(context.exception.status_code, 403)
        remove.assert_not_called()
        delete.assert_not_called()
        cloudinary_delete.assert_not_called()

    def test_approved_vendor_can_remove_own_image_without_live_cloudinary(self):
        product = self.add_product(
            self.owner.id,
            image_public_id="nexcart/products/own-removal",
            image_url="https://res.cloudinary.com/test/own-removal.webp",
        )

        with (
            patch(
                "app.core.product_image_cleanup.delete_product_image"
            ) as delete,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.destroy"
            ) as cloudinary_delete,
        ):
            result = self.remove_as(self.owner.id, product.id)

        response = ProductImageOperationResponse.model_validate(result)
        stored_product = self.session.get(Product, product.id)
        self.assertIsNone(response.product.image_url)
        self.assertIsNone(stored_product.image_public_id)
        delete.assert_called_once_with("nexcart/products/own-removal")
        cloudinary_delete.assert_not_called()

    def test_invalid_image_is_rejected_before_storage_upload(self):
        with (
            patch("app.routes.products.upload_product_image") as upload,
            patch(
                "app.core.product_image_storage.cloudinary.uploader.upload"
            ) as cloudinary_upload,
        ):
            with self.assertRaises(HTTPException) as context:
                self.upload_as(
                    self.owner.id,
                    self.own_product.id,
                    b"not an image",
                )

        self.assertEqual(context.exception.status_code, 422)
        upload.assert_not_called()
        cloudinary_upload.assert_not_called()
        stored_product = self.session.get(Product, self.own_product.id)
        self.assertIsNone(stored_product.image_public_id)


if __name__ == "__main__":
    unittest.main()
