from __future__ import annotations

import os
from dataclasses import dataclass


ALLOWED_KNOWLEDGE_INDEXES = frozenset({"product_knowledge"})
ALLOWED_FALLBACK_MODES = frozenset({"error", "extractive"})


class RagConfigurationError(RuntimeError):
    pass


def _read_str(name: str, default: str, *, max_length: int = 255) -> str:
    value = os.getenv(name, default).strip()
    if not value or len(value) > max_length or "\r" in value or "\n" in value:
        raise RagConfigurationError(f"{name} must be a valid non-empty string.")
    return value


def _read_int(name: str, default: int, *, minimum: int, maximum: int) -> int:
    raw = os.getenv(name, str(default)).strip()
    try:
        value = int(raw)
    except ValueError:
        raise RagConfigurationError(f"{name} must be an integer.") from None
    if value < minimum or value > maximum:
        raise RagConfigurationError(
            f"{name} must be between {minimum} and {maximum}."
        )
    return value


def _read_float(
    name: str,
    default: float,
    *,
    minimum: float,
    maximum: float,
) -> float:
    raw = os.getenv(name, str(default)).strip()
    try:
        value = float(raw)
    except ValueError:
        raise RagConfigurationError(f"{name} must be numeric.") from None
    if value < minimum or value > maximum:
        raise RagConfigurationError(
            f"{name} must be between {minimum} and {maximum}."
        )
    return value


@dataclass(frozen=True)
class RagSettings:
    embedding_model: str
    embedding_dimensions: int
    knowledge_index_name: str
    vector_top_k: int
    keyword_top_k: int
    final_top_k: int
    vector_weight: float
    keyword_weight: float
    rrf_k: int
    bm25_k1: float
    bm25_b: float
    min_vector_similarity: float
    min_keyword_score: float
    min_hybrid_score: float
    history_messages: int
    llm_fallback_mode: str


def get_rag_settings() -> RagSettings:
    embedding_model = _read_str(
        "RAG_EMBEDDING_MODEL",
        "BAAI/bge-small-en-v1.5",
    )
    embedding_dimensions = _read_int(
        "RAG_EMBEDDING_DIMENSIONS",
        384,
        minimum=384,
        maximum=384,
    )
    knowledge_index_name = _read_str(
        "RAG_KNOWLEDGE_INDEX_NAME",
        "product_knowledge",
        max_length=64,
    )
    if knowledge_index_name not in ALLOWED_KNOWLEDGE_INDEXES:
        raise RagConfigurationError(
            "RAG_KNOWLEDGE_INDEX_NAME must reference a supported index."
        )

    vector_weight = _read_float(
        "RAG_VECTOR_WEIGHT",
        0.55,
        minimum=0.0,
        maximum=10.0,
    )
    keyword_weight = _read_float(
        "RAG_KEYWORD_WEIGHT",
        0.45,
        minimum=0.0,
        maximum=10.0,
    )
    if vector_weight <= 0 or keyword_weight <= 0:
        raise RagConfigurationError(
            "Both RAG_VECTOR_WEIGHT and RAG_KEYWORD_WEIGHT must be greater than 0 "
            "to keep hybrid retrieval active."
        )

    llm_fallback_mode = _read_str(
        "RAG_LLM_FALLBACK_MODE",
        "error",
        max_length=32,
    ).lower()
    if llm_fallback_mode not in ALLOWED_FALLBACK_MODES:
        raise RagConfigurationError(
            "RAG_LLM_FALLBACK_MODE must be 'error' or 'extractive'."
        )

    return RagSettings(
        embedding_model=embedding_model,
        embedding_dimensions=embedding_dimensions,
        knowledge_index_name=knowledge_index_name,
        vector_top_k=_read_int("RAG_VECTOR_TOP_K", 12, minimum=1, maximum=100),
        keyword_top_k=_read_int("RAG_KEYWORD_TOP_K", 12, minimum=1, maximum=100),
        final_top_k=_read_int("RAG_FINAL_TOP_K", 5, minimum=1, maximum=20),
        vector_weight=vector_weight,
        keyword_weight=keyword_weight,
        rrf_k=_read_int("RAG_RRF_K", 60, minimum=1, maximum=500),
        bm25_k1=_read_float("RAG_BM25_K1", 1.5, minimum=0.1, maximum=5.0),
        bm25_b=_read_float("RAG_BM25_B", 0.75, minimum=0.0, maximum=1.0),
        min_vector_similarity=_read_float(
            "RAG_MIN_VECTOR_SIMILARITY",
            0.35,
            minimum=0.0,
            maximum=1.0,
        ),
        min_keyword_score=_read_float(
            "RAG_MIN_KEYWORD_SCORE",
            0.12,
            minimum=0.0,
            maximum=1.0,
        ),
        min_hybrid_score=_read_float(
            "RAG_MIN_HYBRID_SCORE",
            0.18,
            minimum=0.0,
            maximum=1.0,
        ),
        history_messages=_read_int(
            "RAG_HISTORY_MESSAGES",
            20,
            minimum=1,
            maximum=50,
        ),
        llm_fallback_mode=llm_fallback_mode,
    )
