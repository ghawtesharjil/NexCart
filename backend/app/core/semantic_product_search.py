import math
import os

from sqlalchemy import func, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.product_embeddings import (
    EMBEDDING_DIMENSIONS,
    ProductEmbeddingError,
    assert_product_embedding_database,
    embed_search_query,
    get_embedding_model_id,
    product_content_fingerprint,
    semantic_product_search_enabled,
)
from app.core.product_eligibility import public_products_query
from app.models import Product, ProductEmbedding
from app.schemas import (
    ProductResponse,
    SemanticProductMatch,
    SemanticProductSearchRequest,
    SemanticProductSearchResponse,
)


MAX_SEMANTIC_CANDIDATES = 2000
SEMANTIC_SEARCH_BATCH_SIZE = 100
POSTGRES_SEARCH_TIMEOUT = "2000ms"


class SemanticProductSearchError(RuntimeError):
    pass


def _minimum_similarity() -> float:
    raw_value = os.getenv("PRODUCT_SEMANTIC_SEARCH_MIN_SIMILARITY", "0.25")
    try:
        value = float(raw_value)
    except ValueError:
        raise SemanticProductSearchError(
            "PRODUCT_SEMANTIC_SEARCH_MIN_SIMILARITY must be numeric."
        ) from None
    if not math.isfinite(value) or value < 0 or value > 1:
        raise SemanticProductSearchError(
            "PRODUCT_SEMANTIC_SEARCH_MIN_SIMILARITY must be between 0 and 1."
        )
    return value


def _set_statement_timeout(db: Session) -> None:
    if db.get_bind().dialect.name == "postgresql":
        db.execute(
            text("SELECT set_config('statement_timeout', :timeout, true)"),
            {"timeout": POSTGRES_SEARCH_TIMEOUT},
        )


def search_products_semantically(
    db: Session,
    request: SemanticProductSearchRequest,
) -> SemanticProductSearchResponse:
    if not semantic_product_search_enabled():
        raise SemanticProductSearchError(
            "Semantic product search is disabled."
        )

    try:
        assert_product_embedding_database(db)
    except ProductEmbeddingError as error:
        raise SemanticProductSearchError(str(error)) from None

    model_id = get_embedding_model_id()
    try:
        query_vector = embed_search_query(request.query)
    except ProductEmbeddingError as error:
        raise SemanticProductSearchError(str(error)) from None

    minimum_similarity = _minimum_similarity()
    try:
        _set_statement_timeout(db)
        distance = ProductEmbedding.embedding.cosine_distance(query_vector)
        query = (
            public_products_query(db)
            .join(
                ProductEmbedding,
                ProductEmbedding.product_id == Product.id,
            )
            .with_entities(
                Product,
                ProductEmbedding.content_fingerprint,
                distance.label("cosine_distance"),
            )
            .filter(
                ProductEmbedding.model_id == model_id,
                ProductEmbedding.embedding_dimensions == EMBEDDING_DIMENSIONS,
                distance <= 1 - minimum_similarity,
            )
        )
        if request.category:
            query = query.filter(
                func.lower(Product.category)
                == request.category.strip().lower()
            )
        if request.min_price is not None:
            query = query.filter(Product.price >= request.min_price)
        if request.max_price is not None:
            query = query.filter(Product.price <= request.max_price)
        if request.in_stock is True:
            query = query.filter(Product.stock > 0)
        elif request.in_stock is False:
            query = query.filter(Product.stock == 0)

        start = (request.page - 1) * request.page_size
        end = start + request.page_size
        candidates: list[tuple[Product, float]] = []
        candidate_offset = 0
        while (
            candidate_offset < MAX_SEMANTIC_CANDIDATES
            and len(candidates) <= end
        ):
            batch_size = min(
                SEMANTIC_SEARCH_BATCH_SIZE,
                MAX_SEMANTIC_CANDIDATES - candidate_offset,
            )
            rows = (
                query.order_by(distance.asc(), Product.id.asc())
                .offset(candidate_offset)
                .limit(batch_size)
                .all()
            )
            if not rows:
                break

            candidate_offset += len(rows)
            for product, fingerprint, cosine_distance in rows:
                if (
                    fingerprint
                    != product_content_fingerprint(product, model_id)
                ):
                    continue
                similarity = max(0.0, min(1.0, 1.0 - float(cosine_distance)))
                candidates.append((product, similarity))
                if len(candidates) > end:
                    break

        selected = candidates[start:end]
        return SemanticProductSearchResponse(
            items=[
                SemanticProductMatch(
                    product=ProductResponse.model_validate(product),
                    similarity=similarity,
                )
                for product, similarity in selected
            ],
            page=request.page,
            page_size=request.page_size,
            has_more=len(candidates) > end,
        )
    except SQLAlchemyError as error:
        raise SemanticProductSearchError(
            f"Semantic product database query failed ({type(error).__name__})."
        ) from None


def product_context_for_chat(
    results: SemanticProductSearchResponse,
) -> list[dict[str, object]]:
    context = []
    for match in results.items:
        product = match.product
        context.append(
            {
                "tool": "search_products",
                "id": product.id,
                "name": product.name,
                "category": product.category,
                "description": (product.description or "")[:500],
                "price": str(product.price),
                "stock": product.stock,
                "similarity": round(match.similarity, 4),
            }
        )
    return context


def product_context_for_product(
    product: ProductResponse,
    *,
    tool: str,
) -> dict[str, object]:
    return {
        "tool": tool,
        "found": True,
        "id": product.id,
        "name": product.name,
        "category": product.category,
        "description": (product.description or "")[:500],
        "price": str(product.price),
        "stock": product.stock,
        "availability": "in_stock" if product.stock > 0 else "out_of_stock",
    }
