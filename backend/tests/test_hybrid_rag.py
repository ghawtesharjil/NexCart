from decimal import Decimal
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.hybrid_rag import search_hybrid_knowledge
from app.core.rag_config import RagConfigurationError, get_rag_settings
from app.database import Base
from app.models import Product, ProductKnowledge, User


def _unit_vector(dim0: float, dim1: float, dim2: float = 0.0) -> list[float]:
    vec = [0.0] * 384
    vec[0] = dim0
    vec[1] = dim1
    vec[2] = dim2
    return vec


class _FakeEmbedder:
    def __init__(self, vector: list[float]):
        self._vector = vector
        self.queries: list[str] = []

    def embed(self, texts):
        self.queries.extend(texts)
        return iter([self._FakeArr(self._vector)])

    class _FakeArr:
        def __init__(self, values):
            self._values = values

        def tolist(self):
            return list(self._values)


class HybridRagTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.approved_vendor = User(
            full_name="Approved Vendor",
            email=f"approved-{uuid4().hex}@example.test",
            hashed_password="hash",
            role="vendor",
            is_active=True,
            vendor_status="approved",
        )
        self.pending_vendor = User(
            full_name="Pending Vendor",
            email=f"pending-{uuid4().hex}@example.test",
            hashed_password="hash",
            role="vendor",
            is_active=True,
            vendor_status="pending",
        )
        self.db.add_all([self.approved_vendor, self.pending_vendor])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _add_product_and_knowledge(
        self,
        *,
        name: str,
        category: str,
        price: str,
        stock: int,
        description: str,
        vector: list[float],
        vendor: User | None = None,
    ) -> tuple[Product, ProductKnowledge]:
        owner = vendor or self.approved_vendor
        product = Product(
            name=name,
            category=category,
            price=Decimal(price),
            stock=stock,
            description=description,
            vendor_id=owner.id,
        )
        self.db.add(product)
        self.db.commit()
        self.db.refresh(product)

        knowledge = ProductKnowledge(
            product_id=product.id,
            doc_type="product",
            title=name,
            content=(
                f"Category: {category}.\n"
                f"Price: ₹{price}.\n"
                f"Description: {description}\n"
                f"Availability: {'In stock' if stock > 0 else 'Out of stock'}."
            ),
            in_stock=stock > 0,
            embedding=vector,
        )
        self.db.add(knowledge)
        self.db.commit()
        self.db.refresh(knowledge)
        return product, knowledge

    def _add_policy(
        self,
        *,
        title: str,
        content: str,
        vector: list[float],
    ) -> ProductKnowledge:
        policy = ProductKnowledge(
            product_id=None,
            doc_type="policy",
            title=title,
            content=content,
            in_stock=True,
            embedding=vector,
        )
        self.db.add(policy)
        self.db.commit()
        self.db.refresh(policy)
        return policy

    def test_rag_config_rejects_invalid_weights_and_index(self):
        with patch.dict(os.environ, {"RAG_VECTOR_WEIGHT": "0"}, clear=False):
            with self.assertRaises(RagConfigurationError):
                get_rag_settings()

        with patch.dict(
            os.environ,
            {"RAG_KNOWLEDGE_INDEX_NAME": "unknown_table"},
            clear=False,
        ):
            with self.assertRaises(RagConfigurationError):
                get_rag_settings()

    def test_hybrid_search_fuses_vector_and_bm25_keyword_signals(self):
        # Product 1 matches BOTH exact SKU keyword ("M331") and vector direction.
        p_both, _ = self._add_product_and_knowledge(
            name="Logitech M331 Silent Wireless Mouse",
            category="Accessories",
            price="1299.00",
            stock=5,
            description="Quiet clicks wireless mouse for laptops.",
            vector=_unit_vector(0.95, 0.30),
        )
        # Product 2 matches vector strongly but lacks exact SKU "M331".
        self._add_product_and_knowledge(
            name="Generic Ergonomic Mouse",
            category="Accessories",
            price="799.00",
            stock=4,
            description="Comfortable office pointing device.",
            vector=_unit_vector(0.98, 0.20),
        )
        self._add_policy(
            title="Shipping and Delivery",
            content="Standard delivery is ₹49 below ₹499 and free above ₹499.",
            vector=_unit_vector(0.0, 1.0),
        )

        embedder = _FakeEmbedder(_unit_vector(1.0, 0.0))
        with patch(
            "app.core.hybrid_rag.get_cached_embedding_model",
            return_value=embedder,
        ):
            hits = search_hybrid_knowledge(
                self.db,
                "Logitech M331 wireless mouse",
                doc_types=("product",),
            )

        self.assertGreaterEqual(len(hits), 1)
        top = hits[0]
        self.assertEqual(top.product_id, p_both.id)
        self.assertEqual(top.retrieval_channels, ("vector", "keyword"))
        self.assertGreater(top.vector_score, 0.8)
        self.assertGreater(top.keyword_score, 0.15)
        self.assertGreater(top.hybrid_score, hits[1].hybrid_score)

    def test_keyword_channel_recovers_exact_sku_even_when_vector_is_orthogonal(self):
        exact_sku, _ = self._add_product_and_knowledge(
            name="Kreo Hive ZX900 Keyboard",
            category="Keyboards",
            price="3499.00",
            stock=2,
            description="Hot-swappable mechanical keyboard model ZX900.",
            vector=_unit_vector(0.0, 1.0),
        )

        embedder = _FakeEmbedder(_unit_vector(1.0, 0.0))
        with patch(
            "app.core.hybrid_rag.get_cached_embedding_model",
            return_value=embedder,
        ):
            hits = search_hybrid_knowledge(
                self.db,
                "ZX900",
                doc_types=("product",),
            )

        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0].product_id, exact_sku.id)
        self.assertEqual(hits[0].retrieval_channels, ("keyword",))
        self.assertEqual(hits[0].vector_score, 0.0)
        self.assertGreater(hits[0].keyword_score, 0.12)

    def test_hybrid_search_excludes_unapproved_vendor_and_applies_price_filters(self):
        self._add_product_and_knowledge(
            name="Unapproved Vendor Laptop",
            category="Electronics",
            price="800.00",
            stock=5,
            description="Should never be visible in RAG.",
            vector=_unit_vector(1.0, 0.0),
            vendor=self.pending_vendor,
        )
        expensive, _ = self._add_product_and_knowledge(
            name="Pro Workstation Laptop",
            category="Electronics",
            price="2500.00",
            stock=5,
            description="High-end laptop.",
            vector=_unit_vector(0.95, 0.1),
        )
        affordable, _ = self._add_product_and_knowledge(
            name="Compact Travel Laptop",
            category="Electronics",
            price="950.00",
            stock=5,
            description="Budget travel laptop.",
            vector=_unit_vector(0.92, 0.15),
        )

        embedder = _FakeEmbedder(_unit_vector(1.0, 0.0))
        with patch(
            "app.core.hybrid_rag.get_cached_embedding_model",
            return_value=embedder,
        ):
            hits = search_hybrid_knowledge(
                self.db,
                "laptop",
                doc_types=("product",),
                max_price=Decimal("1000.00"),
                in_stock=True,
            )

        self.assertEqual([hit.product_id for hit in hits], [affordable.id])
        self.assertNotIn(expensive.id, [hit.product_id for hit in hits])

    def test_irrelevant_query_returns_empty_for_anti_hallucination_fallback(self):
        self._add_policy(
            title="Returns and Refunds",
            content="Returns are allowed within seven calendar days of delivery.",
            vector=_unit_vector(0.0, 1.0),
        )

        embedder = _FakeEmbedder(_unit_vector(0.0, 0.0, 1.0))
        with patch(
            "app.core.hybrid_rag.get_cached_embedding_model",
            return_value=embedder,
        ):
            hits = search_hybrid_knowledge(
                self.db,
                "quantum submarine reactor",
            )

        self.assertEqual(hits, [])


if __name__ == "__main__":
    unittest.main()
