from decimal import Decimal
import unittest
from uuid import uuid4
from unittest.mock import Mock, patch

from pydantic import ValidationError
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.product_embeddings import (
    DEFAULT_EMBEDDING_MODEL,
    ProductEmbeddingConfigurationError,
    assert_product_embedding_database,
    embed_search_query,
    get_embedding_model_id,
    index_products,
    normalize_embedding_text,
    product_content_fingerprint,
    product_embedding_text,
    upsert_product_embedding,
)
from app.core.semantic_product_search import (
    SemanticProductSearchError,
    _minimum_similarity,
    search_products_semantically,
)
from app.database import Base
from app.models import Product, ProductEmbedding, User
from app.schemas import SemanticProductSearchRequest


class FakeEmbeddingModel:
    def __init__(self, dimensions=384):
        self.dimensions = dimensions
        self.calls = 0

    def embed(self, texts):
        for _ in texts:
            self.calls += 1
            yield [0.125] * self.dimensions


class ProductEmbeddingTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

        @event.listens_for(self.engine, "connect")
        def enable_foreign_keys(connection, _):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.vendor = User(
            full_name="Embedding seller",
            email=f"{uuid4().hex}@example.test",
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

    def add_product(self, **overrides):
        values = {
            "name": "  Lightweight   Travel Laptop ",
            "description": None,
            "category": "Electronics",
            "price": Decimal("99.00"),
            "stock": 3,
            "vendor_id": self.vendor.id,
        }
        values.update(overrides)
        product = Product(**values)
        self.session.add(product)
        self.session.commit()
        self.session.refresh(product)
        return product

    def test_text_normalization_and_missing_descriptions(self):
        product = self.add_product()

        self.assertEqual(
            normalize_embedding_text("  café \n\t laptop "),
            "café laptop",
        )
        self.assertEqual(
            product_embedding_text(product),
            "Product: Lightweight Travel Laptop Category: Electronics",
        )

    def test_content_fingerprint_changes_with_semantic_product_fields(self):
        product = self.add_product()
        fingerprint = product_content_fingerprint(
            product,
            DEFAULT_EMBEDDING_MODEL,
        )

        product.description = "Thin aluminum body"

        self.assertNotEqual(
            fingerprint,
            product_content_fingerprint(
                product,
                DEFAULT_EMBEDDING_MODEL,
            ),
        )

    def test_indexing_is_idempotent_updates_changed_content_and_cascades_delete(self):
        product = self.add_product()
        model = FakeEmbeddingModel()

        with patch("app.core.product_embeddings._get_model", return_value=model):
            self.assertTrue(upsert_product_embedding(self.session, product))
            self.session.commit()
            self.assertFalse(upsert_product_embedding(self.session, product))
            product.description = "A lighter laptop for travel"
            self.assertTrue(upsert_product_embedding(self.session, product))
            self.session.commit()

        self.assertEqual(
            self.session.query(ProductEmbedding).filter_by(
                product_id=product.id
            ).count(),
            1,
        )
        self.session.delete(product)
        self.session.commit()
        self.assertIsNone(
            self.session.get(
                ProductEmbedding,
                (product.id, DEFAULT_EMBEDDING_MODEL),
            )
        )

    def test_bulk_index_skips_unchanged_and_supports_forced_regeneration(self):
        self.add_product(name="First")
        self.add_product(name="Second")
        model = FakeEmbeddingModel()

        with patch("app.core.product_embeddings._get_model", return_value=model):
            initial = index_products(self.session, batch_size=1)
            unchanged = index_products(self.session, batch_size=2)
            forced = index_products(
                self.session,
                batch_size=2,
                force=True,
            )

        self.assertEqual((initial.indexed, initial.unchanged), (2, 0))
        self.assertEqual((unchanged.indexed, unchanged.unchanged), (0, 2))
        self.assertEqual((forced.indexed, forced.unchanged), (2, 0))
        self.assertEqual(model.calls, 4)

    def test_model_dimensions_are_verified_against_the_schema(self):
        with (
            patch(
                "app.core.product_embeddings._get_model",
                return_value=FakeEmbeddingModel(dimensions=3),
            ),
            self.assertRaises(ProductEmbeddingConfigurationError),
        ):
            embed_search_query("travel laptop")

    def test_model_identifier_must_not_be_empty(self):
        with (
            patch.dict("os.environ", {"PRODUCT_EMBEDDING_MODEL": ""}),
            self.assertRaises(ProductEmbeddingConfigurationError),
        ):
            get_embedding_model_id()

    def test_database_guard_blocks_any_non_target_postgres_database(self):
        db = Mock()
        db.get_bind.return_value.dialect.name = "postgresql"
        db.execute.return_value.scalar_one.return_value = "marketnest_db"

        with (
            patch.dict(
                "os.environ",
                {
                    "PRODUCT_EMBEDDING_DATABASE_NAME":
                        "marketnest_reconciliation_test",
                },
            ),
            self.assertRaises(ProductEmbeddingConfigurationError),
        ):
            assert_product_embedding_database(db)

        db.execute.assert_called_once()

    def test_search_request_rejects_empty_or_out_of_range_queries(self):
        with self.assertRaises(ValidationError):
            SemanticProductSearchRequest(query="   ")
        with self.assertRaises(ValidationError):
            SemanticProductSearchRequest(query="x" * 4001)

    def test_similarity_threshold_must_be_in_range(self):
        with (
            patch.dict(
                "os.environ",
                {"PRODUCT_SEMANTIC_SEARCH_MIN_SIMILARITY": "1.5"},
            ),
            self.assertRaises(SemanticProductSearchError),
        ):
            _minimum_similarity()


class _RowsQuery:
    def __init__(self, rows):
        self.rows = rows
        self.offset_value = 0
        self.limit_value = 0

    def join(self, *args, **kwargs):
        return self

    def with_entities(self, *args):
        return self

    def filter(self, *args):
        return self

    def order_by(self, *args):
        return self

    def offset(self, value):
        self.offset_value = value
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    def all(self):
        return self.rows[
            self.offset_value : self.offset_value + self.limit_value
        ]


class SemanticProductSearchTests(unittest.TestCase):
    def make_product(self, product_id, name):
        return Product(
            id=product_id,
            name=name,
            description="Good for travel",
            category="Electronics",
            price=Decimal("99.00"),
            stock=2,
            vendor_id=10,
        )

    def test_search_excludes_stale_embeddings_and_paginates_by_similarity(self):
        model_id = DEFAULT_EMBEDDING_MODEL
        first = self.make_product(1, "Travel laptop")
        stale = self.make_product(2, "Old catalog title")
        stale_fingerprint = product_content_fingerprint(stale, model_id)
        stale.name = "Updated catalog title"
        last = self.make_product(3, "Portable laptop")
        rows = [
            (
                first,
                product_content_fingerprint(first, model_id),
                0.1,
            ),
            (stale, stale_fingerprint, 0.15),
            (
                last,
                product_content_fingerprint(last, model_id),
                0.2,
            ),
        ]
        query = _RowsQuery(rows)

        with (
            patch(
                "app.core.semantic_product_search.semantic_product_search_enabled",
                return_value=True,
            ),
            patch(
                "app.core.semantic_product_search.assert_product_embedding_database",
            ),
            patch(
                "app.core.semantic_product_search.get_embedding_model_id",
                return_value=model_id,
            ),
            patch(
                "app.core.semantic_product_search.embed_search_query",
                return_value=[0.1] * 384,
            ),
            patch(
                "app.core.semantic_product_search.public_products_query",
                return_value=query,
            ),
            patch("app.core.semantic_product_search._set_statement_timeout"),
        ):
            results = search_products_semantically(
                Mock(),
                SemanticProductSearchRequest(
                    query="light travel laptop",
                    page_size=1,
                ),
            )

        self.assertEqual([item.product.id for item in results.items], [1])
        self.assertEqual(results.items[0].similarity, 0.9)
        self.assertTrue(results.has_more)

    def test_no_matching_embeddings_returns_an_empty_page(self):
        query = _RowsQuery([])
        with (
            patch(
                "app.core.semantic_product_search.semantic_product_search_enabled",
                return_value=True,
            ),
            patch(
                "app.core.semantic_product_search.assert_product_embedding_database",
            ),
            patch(
                "app.core.semantic_product_search.embed_search_query",
                return_value=[0.1] * 384,
            ),
            patch(
                "app.core.semantic_product_search.public_products_query",
                return_value=query,
            ),
            patch("app.core.semantic_product_search._set_statement_timeout"),
        ):
            results = search_products_semantically(
                Mock(),
                SemanticProductSearchRequest(query="unmatched item"),
            )

        self.assertEqual(results.items, [])
        self.assertFalse(results.has_more)


if __name__ == "__main__":
    unittest.main()
