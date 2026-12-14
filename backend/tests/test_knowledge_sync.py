import unittest
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.models import Product, ProductKnowledge, User
from app.services.knowledge_sync import sync_product_knowledge


class ProductKnowledgeSyncTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.session = self.session_factory()
        self.vendor = User(
            full_name="Knowledge sync vendor",
            email=f"knowledge-{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role="vendor",
            is_active=True,
            vendor_status="approved",
        )
        self.session.add(self.vendor)
        self.session.commit()

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_product(self, *, stock: int = 2) -> Product:
        product = Product(
            name="Knowledge product",
            description="Original product details",
            price=Decimal("125.00"),
            stock=stock,
            category="Regression",
            vendor_id=self.vendor.id,
        )
        self.session.add(product)
        self.session.commit()
        self.session.refresh(product)
        return product

    def sync_with_embedding(self, product_id: int, value: float) -> None:
        with (
            patch(
                "app.services.knowledge_sync.SessionLocal",
                self.session_factory,
            ),
            patch(
                "app.services.knowledge_sync.embed_knowledge_documents",
                return_value=[[value] * 384],
            ),
        ):
            sync_product_knowledge(product_id)

    def knowledge_for(self, product_id: int) -> ProductKnowledge | None:
        return (
            self.session.query(ProductKnowledge)
            .filter(
                ProductKnowledge.product_id == product_id,
                ProductKnowledge.doc_type == "product",
            )
            .one_or_none()
        )

    def test_creates_product_knowledge(self):
        product = self.add_product()

        self.sync_with_embedding(product.id, 0.1)

        knowledge = self.knowledge_for(product.id)
        self.assertIsNotNone(knowledge)
        self.assertEqual(knowledge.title, "Knowledge product")
        self.assertIn("Original product details", knowledge.content)
        self.assertTrue(knowledge.in_stock)
        self.assertEqual(len(knowledge.embedding), 384)

    def test_refreshes_product_knowledge_after_update(self):
        product = self.add_product()
        self.sync_with_embedding(product.id, 0.1)

        product.name = "Updated knowledge product"
        product.description = "Updated details"
        product.price = Decimal("250.00")
        self.session.commit()
        self.sync_with_embedding(product.id, 0.2)

        knowledge = self.knowledge_for(product.id)
        self.assertEqual(knowledge.title, "Updated knowledge product")
        self.assertIn("Updated details", knowledge.content)
        self.assertIn("Price: ₹250.00.", knowledge.content)
        self.assertEqual(knowledge.embedding[0], 0.2)

    def test_marks_product_unavailable_when_stock_reaches_zero(self):
        product = self.add_product()
        self.sync_with_embedding(product.id, 0.1)

        product.stock = 0
        self.session.commit()
        self.sync_with_embedding(product.id, 0.2)

        knowledge = self.knowledge_for(product.id)
        self.assertFalse(knowledge.in_stock)
        self.assertIn("Availability: Out of stock.", knowledge.content)

    def test_deletes_knowledge_when_product_no_longer_exists(self):
        product = self.add_product()
        self.sync_with_embedding(product.id, 0.1)

        self.session.delete(product)
        self.session.commit()
        with patch(
            "app.services.knowledge_sync.SessionLocal",
            self.session_factory,
        ):
            sync_product_knowledge(product.id)

        self.assertEqual(self.session.query(ProductKnowledge).count(), 0)


if __name__ == "__main__":
    unittest.main()
