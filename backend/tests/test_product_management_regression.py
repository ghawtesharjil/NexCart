import unittest
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException
from fastapi import BackgroundTasks
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from unittest.mock import patch

from app.core.dependencies import get_product_manager
from app.database import Base
from app.models import Product, ProductKnowledge, User
from app.routes import products
from app.schemas import ProductCreate, ProductUpdate


class ProductManagementRegressionTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.vendor = self.add_user("vendor", "approved")
        self.other_vendor = self.add_user("vendor", "approved")
        self.pending_vendor = self.add_user("vendor", "pending")
        self.customer = self.add_user("customer")
        self.admin = self.add_user("admin")
        self.own_product = self.add_product(self.vendor.id, "Owner listing")
        self.foreign_product = self.add_product(
            self.other_vendor.id,
            "Other listing",
        )

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_user(self, role: str, vendor_status: str | None = None) -> User:
        user = User(
            full_name=f"Product regression {role}",
            email=f"{role}-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=True,
            vendor_status=vendor_status,
        )
        self.session.add(user)
        self.session.commit()
        self.session.refresh(user)
        return user

    def add_product(self, vendor_id: int, name: str) -> Product:
        product = Product(
            name=name,
            description="Regression product",
            price=25,
            stock=3,
            category="Regression",
            vendor_id=vendor_id,
        )
        self.session.add(product)
        self.session.commit()
        self.session.refresh(product)
        return product

    def test_product_schemas_match_database_bounds_and_nullability(self):
        valid_product = ProductCreate(
            name="P" * 150,
            price=Decimal("99999999.99"),
            stock=0,
            category="C" * 100,
        )
        self.assertEqual(len(valid_product.name), 150)
        self.assertEqual(valid_product.price, Decimal("99999999.99"))

        invalid_payloads = (
            {"name": "P" * 151, "price": 1, "category": "Category"},
            {"name": "Product", "price": 1, "category": "C" * 101},
            {"name": "Product", "price": Decimal("100000000"), "category": "Category"},
            {"name": "Product", "price": Decimal("1.001"), "category": "Category"},
            {"name": " ", "price": 1, "category": "Category"},
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload), self.assertRaises(ValidationError):
                ProductCreate(**payload)

        for field in ("name", "price", "stock", "category"):
            with self.subTest(field=field), self.assertRaises(ValidationError):
                ProductUpdate(**{field: None})

        self.assertIsNone(ProductUpdate(description=None).description)

    def test_vendor_product_crud_is_owner_scoped(self):
        created = products.create_product(
            ProductCreate(
                name="New listing",
                description="Created through the vendor route",
                price=49.99,
                stock=4,
                category="Regression",
            ),
            BackgroundTasks(),
            self.session,
            self.vendor,
        )
        self.assertEqual(created.vendor_id, self.vendor.id)

        vendor_listings = products.get_my_products(self.session, self.vendor)
        self.assertEqual(
            {product.id for product in vendor_listings},
            {self.own_product.id, created.id},
        )
        admin_listings = products.get_my_products(self.session, self.admin)
        self.assertEqual(
            {product.id for product in admin_listings},
            {self.own_product.id, self.foreign_product.id, created.id},
        )

        updated = products.update_product(
            self.own_product.id,
            ProductUpdate(price=35, stock=8),
            BackgroundTasks(),
            self.session,
            self.vendor,
        )
        self.assertEqual(updated.price, 35)
        self.assertEqual(updated.stock, 8)

        with self.assertRaises(HTTPException) as update_denied:
            products.update_product(
                self.foreign_product.id,
                ProductUpdate(name="Unauthorized change"),
                BackgroundTasks(),
                self.session,
                self.vendor,
            )
        self.assertEqual(update_denied.exception.status_code, 403)
        self.session.expire_all()
        unchanged = self.session.get(Product, self.foreign_product.id)
        self.assertEqual(unchanged.name, "Other listing")

        with self.assertRaises(HTTPException) as delete_denied:
            products.delete_product(
                self.foreign_product.id,
                self.session,
                self.vendor,
            )
        self.assertEqual(delete_denied.exception.status_code, 403)
        deletion = products.delete_product(
            created.id,
            self.session,
            self.vendor,
        )
        self.assertEqual(deletion["message"], "Product deleted successfully")
        self.assertIsNone(self.session.get(Product, created.id))

    def test_create_and_semantic_field_updates_schedule_embedding_sync(self):
        create_tasks = BackgroundTasks()
        with patch(
            "app.routes.products.semantic_product_search_enabled",
            return_value=True,
        ):
            created = products.create_product(
                ProductCreate(
                    name="Fresh listing",
                    description="New local embedding",
                    price=39.99,
                    stock=2,
                    category="Regression",
                ),
                create_tasks,
                self.session,
                self.vendor,
            )

        self.assertEqual(
            [task.func for task in create_tasks.tasks],
            [
                products.sync_product_knowledge,
                products.sync_product_embedding_in_background,
            ],
        )
        self.assertTrue(
            all(task.args == (created.id,) for task in create_tasks.tasks)
        )

        inventory_tasks = BackgroundTasks()
        content_tasks = BackgroundTasks()
        with patch(
            "app.routes.products.semantic_product_search_enabled",
            return_value=True,
        ):
            products.update_product(
                created.id,
                ProductUpdate(stock=5),
                inventory_tasks,
                self.session,
                self.vendor,
            )
            products.update_product(
                created.id,
                ProductUpdate(description="Updated searchable text"),
                content_tasks,
                self.session,
                self.vendor,
            )

        self.assertEqual(
            [task.func for task in inventory_tasks.tasks],
            [products.sync_product_knowledge],
        )
        self.assertEqual(
            {task.func for task in content_tasks.tasks},
            {
                products.sync_product_embedding_in_background,
                products.sync_product_knowledge,
            },
        )
        self.assertTrue(
            all(task.args == (created.id,) for task in content_tasks.tasks)
        )

    def test_product_lifecycle_schedules_knowledge_sync_and_deletes_document(self):
        create_tasks = BackgroundTasks()
        with patch(
            "app.routes.products.semantic_product_search_enabled",
            return_value=False,
        ):
            created = products.create_product(
                ProductCreate(
                    name="Knowledge lifecycle",
                    description="A product for sync route coverage",
                    price=39.99,
                    stock=2,
                    category="Regression",
                ),
                create_tasks,
                self.session,
                self.vendor,
            )

        self.assertEqual(
            [task.func for task in create_tasks.tasks],
            [products.sync_product_knowledge],
        )

        self.session.add(
            ProductKnowledge(
                product_id=created.id,
                doc_type="product",
                title=created.name,
                content="Old knowledge",
                in_stock=True,
                embedding=[0.1] * 384,
            )
        )
        self.session.commit()

        update_tasks = BackgroundTasks()
        products.update_product(
            created.id,
            ProductUpdate(stock=0),
            update_tasks,
            self.session,
            self.vendor,
        )
        self.assertEqual(
            [task.func for task in update_tasks.tasks],
            [products.sync_product_knowledge],
        )

        delete_tasks = BackgroundTasks()
        products.delete_product(
            created.id,
            self.session,
            self.vendor,
            delete_tasks,
        )
        self.assertEqual(
            [task.func for task in delete_tasks.tasks],
            [products.sync_product_knowledge],
        )
        self.assertEqual(self.session.query(ProductKnowledge).count(), 0)

    def test_customers_and_unapproved_vendors_cannot_manage_products(self):
        for user in (self.customer, self.pending_vendor):
            with self.subTest(user_role=user.role):
                with self.assertRaises(HTTPException) as denied:
                    get_product_manager(user)
                self.assertEqual(denied.exception.status_code, 403)
