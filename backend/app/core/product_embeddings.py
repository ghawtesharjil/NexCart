from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import threading
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from sqlalchemy import func, text
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Product, ProductEmbedding

if TYPE_CHECKING:
    from fastembed import TextEmbedding


logger = logging.getLogger(__name__)

DEFAULT_EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
EMBEDDING_DIMENSIONS = 384
MAX_EMBEDDING_TEXT_LENGTH = 4000


class ProductEmbeddingError(RuntimeError):
    pass


class ProductEmbeddingConfigurationError(ProductEmbeddingError):
    pass


@dataclass(frozen=True)
class ProductIndexSummary:
    indexed: int
    unchanged: int


_model_cache: dict[str, TextEmbedding] = {}
_model_lock = threading.Lock()


def semantic_product_search_enabled() -> bool:
    value = os.getenv("PRODUCT_SEMANTIC_SEARCH_ENABLED", "false").strip().lower()
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off", ""}:
        return False
    raise ProductEmbeddingConfigurationError(
        "PRODUCT_SEMANTIC_SEARCH_ENABLED must be a boolean value."
    )


def get_embedding_model_id() -> str:
    model_id = os.getenv(
        "PRODUCT_EMBEDDING_MODEL",
        DEFAULT_EMBEDDING_MODEL,
    ).strip()
    if not model_id:
        raise ProductEmbeddingConfigurationError(
            "PRODUCT_EMBEDDING_MODEL must not be empty."
        )
    if len(model_id) > 255:
        raise ProductEmbeddingConfigurationError(
            "PRODUCT_EMBEDDING_MODEL must be at most 255 characters."
        )
    return model_id


def assert_product_embedding_database(db: Session) -> None:
    dialect = db.get_bind().dialect.name
    if dialect == "sqlite":
        return
    if dialect != "postgresql":
        raise ProductEmbeddingConfigurationError(
            "Product embeddings require PostgreSQL."
        )

    expected_database = os.getenv(
        "PRODUCT_EMBEDDING_DATABASE_NAME",
        "marketnest_reconciliation_test",
    ).strip()
    if not expected_database:
        raise ProductEmbeddingConfigurationError(
            "PRODUCT_EMBEDDING_DATABASE_NAME must not be empty."
        )

    try:
        current_database = db.execute(
            text("SELECT current_database()")
        ).scalar_one()
    except SQLAlchemyError as error:
        raise ProductEmbeddingError(
            "The product embedding database target could not be verified "
            f"({type(error).__name__})."
        ) from None
    if current_database != expected_database:
        raise ProductEmbeddingConfigurationError(
            "Product embeddings are disabled for the connected database."
        )


def normalize_embedding_text(value: str | None) -> str:
    normalized = unicodedata.normalize("NFKC", value or "")
    return re.sub(r"\s+", " ", normalized).strip()


def product_embedding_text(product: Product) -> str:
    name = normalize_embedding_text(product.name)
    category = normalize_embedding_text(product.category)
    description = normalize_embedding_text(product.description)
    parts = []
    if name:
        parts.append(f"Product: {name}")
    if category:
        parts.append(f"Category: {category}")
    if description:
        parts.append(f"Description: {description}")
    text = normalize_embedding_text(" ".join(parts))
    return text[:MAX_EMBEDDING_TEXT_LENGTH] or "Product listing"


def product_content_fingerprint(product: Product, model_id: str) -> str:
    content = json.dumps(
        [
            normalize_embedding_text(product.name),
            normalize_embedding_text(product.category),
            normalize_embedding_text(product.description),
        ],
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(
        f"{model_id}\0{content}".encode("utf-8")
    ).hexdigest()


def _get_model(model_id: str) -> TextEmbedding:
    with _model_lock:
        cached_model = _model_cache.get(model_id)
        if cached_model is not None:
            return cached_model

        try:
            from fastembed import TextEmbedding

            cache_path = os.getenv("FASTEMBED_CACHE_PATH", "").strip()
            if cache_path:
                resolved_cache_path = Path(cache_path).expanduser()
                if not resolved_cache_path.is_absolute():
                    resolved_cache_path = (
                        Path(__file__).resolve().parents[2]
                        / resolved_cache_path
                    )
            else:
                resolved_cache_path = (
                    Path(__file__).resolve().parents[2]
                    / ".cache"
                    / "fastembed"
                )
            model = TextEmbedding(
                model_name=model_id,
                cache_dir=str(resolved_cache_path.resolve()),
            )
        except (ImportError, OSError, RuntimeError, ValueError) as error:
            raise ProductEmbeddingConfigurationError(
                "The configured local product embedding model could not be loaded "
                f"({type(error).__name__})."
            ) from None

        _model_cache[model_id] = model
        return model


def get_cached_embedding_model(model_id: str) -> TextEmbedding:
    return _get_model(model_id)


def _embed(text: str, model_id: str) -> list[float]:
    normalized = normalize_embedding_text(text)
    if not normalized:
        raise ProductEmbeddingError("Embedding input must not be empty.")

    model = _get_model(model_id)
    try:
        vector = next(iter(model.embed([normalized])), None)
    except (OSError, RuntimeError, ValueError) as error:
        raise ProductEmbeddingError(
            f"Local product embedding failed ({type(error).__name__})."
        ) from None

    if vector is None:
        raise ProductEmbeddingError("The embedding model returned no vector.")

    values = [float(value) for value in vector]
    if len(values) != EMBEDDING_DIMENSIONS:
        raise ProductEmbeddingConfigurationError(
            "The configured embedding model returned "
            f"{len(values)} dimensions; the database schema requires "
            f"{EMBEDDING_DIMENSIONS}."
        )
    if any(not math.isfinite(value) for value in values):
        raise ProductEmbeddingError(
            "The embedding model returned a non-finite value."
        )
    return values


def embed_search_query(query: str) -> list[float]:
    return _embed(query, get_embedding_model_id())


def upsert_product_embedding(
    db: Session,
    product: Product,
    *,
    force: bool = False,
) -> bool:
    model_id = get_embedding_model_id()
    content = product_embedding_text(product)
    fingerprint = product_content_fingerprint(product, model_id)
    existing = db.get(ProductEmbedding, (product.id, model_id))
    if not force and (
        existing is not None
        and existing.content_fingerprint == fingerprint
        and existing.embedding_dimensions == EMBEDDING_DIMENSIONS
    ):
        return False

    vector = _embed(content, model_id)
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        insert = postgresql_insert
    elif dialect == "sqlite":
        insert = sqlite_insert
    else:
        raise ProductEmbeddingError(
            f"Product embedding indexing does not support {dialect}."
        )

    statement = insert(ProductEmbedding).values(
        product_id=product.id,
        model_id=model_id,
        embedding_dimensions=EMBEDDING_DIMENSIONS,
        content_fingerprint=fingerprint,
        embedding=vector,
    )
    statement = statement.on_conflict_do_update(
        index_elements=[
            ProductEmbedding.product_id,
            ProductEmbedding.model_id,
        ],
        set_={
            "embedding_dimensions": EMBEDDING_DIMENSIONS,
            "content_fingerprint": fingerprint,
            "embedding": vector,
            "updated_at": func.now(),
        },
    )
    db.execute(statement)
    return True


def index_products(
    db: Session,
    *,
    batch_size: int = 100,
    force: bool = False,
) -> ProductIndexSummary:
    if batch_size < 1 or batch_size > 1000:
        raise ValueError("batch_size must be between 1 and 1000.")
    assert_product_embedding_database(db)

    indexed = 0
    unchanged = 0
    last_product_id = 0
    while True:
        products = (
            db.query(Product)
            .filter(Product.id > last_product_id)
            .order_by(Product.id)
            .limit(batch_size)
            .all()
        )
        if not products:
            break

        try:
            for product in products:
                if upsert_product_embedding(db, product, force=force):
                    indexed += 1
                else:
                    unchanged += 1
            db.commit()
        except (ProductEmbeddingError, SQLAlchemyError):
            db.rollback()
            raise

        last_product_id = products[-1].id

    return ProductIndexSummary(indexed=indexed, unchanged=unchanged)


def sync_product_embedding_in_background(product_id: int) -> None:
    db = SessionLocal()
    try:
        assert_product_embedding_database(db)
        product = db.get(Product, product_id)
        if product is None:
            return
        if upsert_product_embedding(db, product):
            db.commit()
        else:
            db.rollback()
    except (ProductEmbeddingError, SQLAlchemyError) as error:
        db.rollback()
        logger.error(
            "Product embedding sync failed product_id=%s error_type=%s",
            product_id,
            type(error).__name__,
        )
    finally:
        db.close()
