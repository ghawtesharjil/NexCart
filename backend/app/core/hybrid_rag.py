from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from decimal import Decimal
import logging
import math
import re
from typing import Literal, Sequence

from sqlalchemy import func, or_, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.product_eligibility import public_products_query
from app.core.product_embeddings import (
    ProductEmbeddingError,
    get_cached_embedding_model,
    normalize_embedding_text,
)
from app.core.rag_config import RagSettings, get_rag_settings
from app.models import Product, ProductKnowledge


logger = logging.getLogger(__name__)

POSTGRES_HYBRID_TIMEOUT = "2000ms"
MAX_SQLITE_CORPUS = 2000
MAX_LEXICAL_CANDIDATES = 100

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "can",
        "do",
        "for",
        "from",
        "how",
        "i",
        "in",
        "is",
        "it",
        "me",
        "my",
        "of",
        "on",
        "or",
        "our",
        "show",
        "tell",
        "that",
        "the",
        "this",
        "to",
        "we",
        "what",
        "where",
        "which",
        "with",
        "you",
        "your",
    }
)


class HybridRagSearchError(RuntimeError):
    pass


@dataclass(frozen=True)
class HybridSearchHit:
    knowledge_id: int
    doc_type: Literal["product", "policy"]
    product_id: int | None
    title: str
    content: str
    in_stock: bool
    vector_score: float
    keyword_score: float
    rrf_score: float
    hybrid_score: float
    retrieval_channels: tuple[str, ...]
    product: Product | None = None


def tokenize_text(text_value: str) -> list[str]:
    """Tokenize text into lowercase alphanumeric terms, removing common filler words."""
    normalized = normalize_embedding_text(text_value).casefold()
    raw_tokens = _TOKEN_RE.findall(normalized)
    filtered = [token for token in raw_tokens if token not in _STOPWORDS]
    return filtered or raw_tokens


def _escaped_like_pattern(token: str) -> str:
    escaped = token.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _cosine_similarity(left: Sequence[float], right: Sequence[float]) -> float:
    if len(left) != len(right) or not left:
        return 0.0
    dot = sum(float(a) * float(b) for a, b in zip(left, right))
    norm_left = math.sqrt(sum(float(a) * float(a) for a in left))
    norm_right = math.sqrt(sum(float(b) * float(b) for b in right))
    if norm_left == 0.0 or norm_right == 0.0:
        return 0.0
    similarity = dot / (norm_left * norm_right)
    return max(0.0, min(1.0, similarity))


def _embed_query(query: str, settings: RagSettings) -> list[float]:
    normalized = normalize_embedding_text(query)
    if not normalized:
        raise HybridRagSearchError("Search query must not be empty.")
    try:
        model = get_cached_embedding_model(settings.embedding_model)
        vector = next(iter(model.embed([normalized])), None)
    except (ProductEmbeddingError, OSError, RuntimeError, ValueError) as error:
        raise HybridRagSearchError(
            f"Query embedding failed ({type(error).__name__})."
        ) from None

    if vector is None:
        raise HybridRagSearchError("Query embedding returned no vector.")
    raw_values = vector.tolist() if hasattr(vector, "tolist") else vector
    values = [float(value) for value in raw_values]
    if len(values) != settings.embedding_dimensions:
        raise HybridRagSearchError(
            f"Embedding model returned {len(values)} dimensions; "
            f"expected {settings.embedding_dimensions}."
        )
    if any(not math.isfinite(value) for value in values):
        raise HybridRagSearchError("Embedding model returned non-finite values.")
    return values


def _bm25_scores(
    query_tokens: list[str],
    documents: Sequence[ProductKnowledge],
    *,
    k1: float,
    b: float,
    total_corpus_size: int | None = None,
) -> dict[int, float]:
    """Compute Okapi BM25 lexical scores with 2x title-field weighting."""
    if not query_tokens or not documents:
        return {}

    unique_query_terms = list(dict.fromkeys(query_tokens))
    doc_term_freqs: dict[int, Counter[str]] = {}
    doc_lengths: dict[int, int] = {}
    df: Counter[str] = Counter()

    for doc in documents:
        title_tokens = tokenize_text(doc.title or "")
        body_tokens = tokenize_text(doc.content or "")
        # Weight title terms 2x to mirror e-commerce title prominence.
        counts = Counter(body_tokens)
        for token in title_tokens:
            counts[token] += 2
        length = len(body_tokens) + (2 * len(title_tokens))
        doc_term_freqs[doc.id] = counts
        doc_lengths[doc.id] = max(length, 1)
        for term in set(counts.keys()):
            if term in unique_query_terms:
                df[term] += 1

    corpus_size = max(total_corpus_size or len(documents), len(documents), 1)
    avgdl = max(sum(doc_lengths.values()) / len(documents), 1.0)

    raw_scores: dict[int, float] = {}
    for doc in documents:
        counts = doc_term_freqs[doc.id]
        dl = doc_lengths[doc.id]
        score = 0.0
        for term in unique_query_terms:
            tf = counts.get(term, 0)
            if tf <= 0:
                continue
            doc_freq = df.get(term, 0)
            idf = math.log(
                ((corpus_size - doc_freq + 0.5) / (doc_freq + 0.5)) + 1.0
            )
            denom = tf + k1 * (1.0 - b + b * (dl / avgdl))
            score += idf * ((tf * (k1 + 1.0)) / denom)
        if score > 0.0:
            raw_scores[doc.id] = score

    # Saturating normalization to [0, 1) so single-doc matches stay calibrated.
    return {
        doc_id: raw_score / (raw_score + 2.0)
        for doc_id, raw_score in raw_scores.items()
    }


def _apply_doc_type_filter(
    query,
    doc_types: Sequence[Literal["product", "policy"]] | None,
):
    if doc_types:
        return query.filter(ProductKnowledge.doc_type.in_(list(doc_types)))
    return query


def _vector_candidates(
    db: Session,
    query_vector: list[float],
    settings: RagSettings,
    *,
    doc_types: Sequence[Literal["product", "policy"]] | None,
) -> dict[int, tuple[ProductKnowledge, float]]:
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        distance = ProductKnowledge.embedding.cosine_distance(query_vector)
        stmt = _apply_doc_type_filter(
            db.query(ProductKnowledge, distance.label("cosine_distance")),
            doc_types,
        )
        rows = (
            stmt.order_by(distance.asc(), ProductKnowledge.id.asc())
            .limit(settings.vector_top_k)
            .all()
        )
        return {
            doc.id: (doc, max(0.0, min(1.0, 1.0 - float(dist))))
            for doc, dist in rows
        }

    # SQLite fallback for unit tests using real vector scoring in Python.
    rows = (
        _apply_doc_type_filter(db.query(ProductKnowledge), doc_types)
        .order_by(ProductKnowledge.id.asc())
        .limit(MAX_SQLITE_CORPUS)
        .all()
    )
    scored: list[tuple[ProductKnowledge, float]] = []
    for doc in rows:
        if doc.embedding is None:
            continue
        sim = _cosine_similarity(query_vector, list(doc.embedding))
        scored.append((doc, sim))
    scored.sort(key=lambda item: (-item[1], item[0].id))
    return {doc.id: (doc, sim) for doc, sim in scored[: settings.vector_top_k]}


def _keyword_candidates(
    db: Session,
    query_text: str,
    query_tokens: list[str],
    settings: RagSettings,
    *,
    doc_types: Sequence[Literal["product", "policy"]] | None,
) -> dict[int, tuple[ProductKnowledge, float]]:
    if not query_tokens:
        return {}

    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        combined_text = func.coalesce(ProductKnowledge.title, "") + " " + func.coalesce(
            ProductKnowledge.content, ""
        )
        fts_condition = func.to_tsvector("english", combined_text).op("@@")(
            func.websearch_to_tsquery("english", query_text)
        )
        like_clauses = []
        for token in query_tokens[:8]:
            pattern = _escaped_like_pattern(token)
            like_clauses.append(ProductKnowledge.title.ilike(pattern, escape="\\"))
            like_clauses.append(ProductKnowledge.content.ilike(pattern, escape="\\"))

        stmt = _apply_doc_type_filter(db.query(ProductKnowledge), doc_types)
        candidates = (
            stmt.filter(or_(fts_condition, *like_clauses))
            .limit(MAX_LEXICAL_CANDIDATES)
            .all()
        )
        total_docs = (
            _apply_doc_type_filter(db.query(func.count(ProductKnowledge.id)), doc_types)
            .scalar()
            or len(candidates)
        )
    else:
        candidates = (
            _apply_doc_type_filter(db.query(ProductKnowledge), doc_types)
            .order_by(ProductKnowledge.id.asc())
            .limit(MAX_SQLITE_CORPUS)
            .all()
        )
        total_docs = len(candidates)

    bm25_map = _bm25_scores(
        query_tokens,
        candidates,
        k1=settings.bm25_k1,
        b=settings.bm25_b,
        total_corpus_size=total_docs,
    )
    docs_by_id = {doc.id: doc for doc in candidates}
    ranked_ids = sorted(
        bm25_map.keys(),
        key=lambda doc_id: (-bm25_map[doc_id], doc_id),
    )[: settings.keyword_top_k]
    return {doc_id: (docs_by_id[doc_id], bm25_map[doc_id]) for doc_id in ranked_ids}


def _live_products_by_id(
    db: Session,
    product_ids: Sequence[int],
) -> dict[int, Product]:
    unique_ids = sorted({pid for pid in product_ids if pid is not None})
    if not unique_ids:
        return {}
    products = (
        public_products_query(db)
        .filter(Product.id.in_(unique_ids))
        .all()
    )
    return {product.id: product for product in products}


def _matches_product_filters(
    product: Product,
    *,
    category: str | None = None,
    min_price: Decimal | None = None,
    max_price: Decimal | None = None,
    in_stock: bool | None = None,
) -> bool:
    if category and product.category.strip().lower() != category.strip().lower():
        return False
    price = Decimal(product.price)
    if min_price is not None and price < min_price:
        return False
    if max_price is not None and price > max_price:
        return False
    if in_stock is True and product.stock <= 0:
        return False
    if in_stock is False and product.stock > 0:
        return False
    return True


def _rerank_bonus(
    query_text: str,
    query_tokens: list[str],
    doc: ProductKnowledge,
    *,
    prefer_in_stock: bool,
) -> float:
    bonus = 0.0
    normalized_query = " ".join(query_text.casefold().split())
    normalized_title = " ".join((doc.title or "").casefold().split())
    if normalized_query and normalized_title:
        if normalized_query == normalized_title:
            bonus += 0.12
        elif normalized_query in normalized_title or (
            len(normalized_title) >= 4 and normalized_title in normalized_query
        ):
            bonus += 0.07

    if query_tokens and normalized_title:
        title_tokens = set(tokenize_text(doc.title or ""))
        overlap = sum(1 for token in set(query_tokens) if token in title_tokens)
        if overlap:
            bonus += min(0.06, 0.02 * overlap)

    if doc.doc_type == "product" and prefer_in_stock and doc.in_stock:
        bonus += 0.02
    return bonus


def search_hybrid_knowledge(
    db: Session,
    query_text: str,
    *,
    doc_types: Sequence[Literal["product", "policy"]] | None = None,
    category: str | None = None,
    min_price: Decimal | None = None,
    max_price: Decimal | None = None,
    in_stock: bool | None = None,
    prefer_in_stock: bool = True,
    limit: int | None = None,
    settings: RagSettings | None = None,
) -> list[HybridSearchHit]:
    """
    Execute hybrid retrieval (dense pgvector cosine + Okapi BM25 keyword search),
    fuse rankings via weighted RRF + weighted score normalization, rerank, and
    enforce public product visibility.
    """
    cfg = settings or get_rag_settings()
    normalized_query = normalize_embedding_text(query_text)
    if not normalized_query:
        raise HybridRagSearchError("Search query must not be empty.")

    try:
        if db.get_bind().dialect.name == "postgresql":
            db.execute(
                text("SELECT set_config('statement_timeout', :timeout, true)"),
                {"timeout": POSTGRES_HYBRID_TIMEOUT},
            )
        has_rows = (
            _apply_doc_type_filter(
                db.query(ProductKnowledge.id),
                doc_types,
            )
            .limit(1)
            .first()
            is not None
        )
        if not has_rows:
            return []
    except SQLAlchemyError as error:
        raise HybridRagSearchError(
            f"Hybrid knowledge query failed ({type(error).__name__})."
        ) from None

    query_vector = _embed_query(normalized_query, cfg)
    query_tokens = tokenize_text(normalized_query)

    try:
        vector_hits = _vector_candidates(
            db,
            query_vector,
            cfg,
            doc_types=doc_types,
        )
        keyword_hits = _keyword_candidates(
            db,
            normalized_query,
            query_tokens,
            cfg,
            doc_types=doc_types,
        )
    except SQLAlchemyError as error:
        raise HybridRagSearchError(
            f"Hybrid knowledge query failed ({type(error).__name__})."
        ) from None

    vector_ranks = {
        doc_id: rank
        for rank, doc_id in enumerate(
            sorted(
                vector_hits.keys(),
                key=lambda item_id: (-vector_hits[item_id][1], item_id),
            ),
            start=1,
        )
    }
    keyword_ranks = {
        doc_id: rank
        for rank, doc_id in enumerate(
            sorted(
                keyword_hits.keys(),
                key=lambda item_id: (-keyword_hits[item_id][1], item_id),
            ),
            start=1,
        )
    }

    all_docs: dict[int, ProductKnowledge] = {}
    for doc_id, (doc, _score) in vector_hits.items():
        all_docs[doc_id] = doc
    for doc_id, (doc, _score) in keyword_hits.items():
        all_docs[doc_id] = doc

    if not all_docs:
        return []

    live_products = _live_products_by_id(
        db,
        [
            doc.product_id
            for doc in all_docs.values()
            if doc.doc_type == "product" and doc.product_id is not None
        ],
    )

    total_weight = cfg.vector_weight + cfg.keyword_weight
    max_rrf = total_weight / (cfg.rrf_k + 1.0)
    has_product_filters = any(
        value is not None for value in (category, min_price, max_price, in_stock)
    )

    fused_hits: list[HybridSearchHit] = []
    for doc_id, doc in all_docs.items():
        matched_product: Product | None = None
        if doc.doc_type == "product":
            if doc.product_id is not None:
                matched_product = live_products.get(doc.product_id)
                if matched_product is None:
                    # Skip deleted, inactive, or unapproved-vendor products.
                    continue
                if has_product_filters and not _matches_product_filters(
                    matched_product,
                    category=category,
                    min_price=min_price,
                    max_price=max_price,
                    in_stock=in_stock,
                ):
                    continue
            elif has_product_filters:
                continue

        vec_score = vector_hits[doc_id][1] if doc_id in vector_hits else 0.0
        kw_score = keyword_hits[doc_id][1] if doc_id in keyword_hits else 0.0

        rrf_raw = 0.0
        channels: list[str] = []
        if doc_id in vector_ranks and vec_score >= cfg.min_vector_similarity:
            rrf_raw += cfg.vector_weight / (cfg.rrf_k + vector_ranks[doc_id])
            channels.append("vector")
        elif doc_id in vector_ranks and vec_score > 0.0:
            rrf_raw += (cfg.vector_weight * 0.5) / (cfg.rrf_k + vector_ranks[doc_id])

        if doc_id in keyword_ranks and kw_score >= cfg.min_keyword_score:
            rrf_raw += cfg.keyword_weight / (cfg.rrf_k + keyword_ranks[doc_id])
            channels.append("keyword")
        elif doc_id in keyword_ranks and kw_score > 0.0:
            rrf_raw += (cfg.keyword_weight * 0.5) / (cfg.rrf_k + keyword_ranks[doc_id])

        if not channels:
            continue

        norm_rrf = min(1.0, rrf_raw / max_rrf) if max_rrf > 0 else 0.0
        weighted_score = (
            (cfg.vector_weight * vec_score) + (cfg.keyword_weight * kw_score)
        ) / total_weight
        bonus = _rerank_bonus(
            normalized_query,
            query_tokens,
            doc,
            prefer_in_stock=prefer_in_stock,
        )
        hybrid_score = min(1.0, (0.5 * norm_rrf) + (0.5 * weighted_score) + bonus)

        if hybrid_score < cfg.min_hybrid_score:
            continue

        fused_hits.append(
            HybridSearchHit(
                knowledge_id=doc.id,
                doc_type="product" if doc.doc_type == "product" else "policy",
                product_id=doc.product_id,
                title=doc.title,
                content=doc.content,
                in_stock=(
                    matched_product.stock > 0
                    if matched_product is not None
                    else bool(doc.in_stock)
                ),
                vector_score=round(vec_score, 4),
                keyword_score=round(kw_score, 4),
                rrf_score=round(norm_rrf, 4),
                hybrid_score=round(hybrid_score, 4),
                retrieval_channels=tuple(channels),
                product=matched_product,
            )
        )

    fused_hits.sort(
        key=lambda hit: (
            -hit.hybrid_score,
            -len(hit.retrieval_channels),
            -hit.vector_score,
            -hit.keyword_score,
            hit.knowledge_id,
        )
    )
    return fused_hits[: (limit or cfg.final_top_k)]
