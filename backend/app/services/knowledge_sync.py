from __future__ import annotations

from decimal import Decimal
from typing import Literal, TypedDict

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.product_embeddings import get_cached_embedding_model
from app.core.rag_config import get_rag_settings
from app.database import SessionLocal
from app.models import Product, ProductKnowledge

REFRESH_LOCK_ID = 1313164099


class KnowledgeDocument(TypedDict):
    product_id: int | None
    doc_type: Literal["product", "policy"]
    title: str
    content: str
    in_stock: bool


def _clean_text(value: str | None) -> str:
    return " ".join((value or "").split())


def format_product(product: Product) -> KnowledgeDocument:
    name = _clean_text(product.name) or f"Product {product.id}"
    category = _clean_text(product.category) or "Uncategorized"
    description = _clean_text(product.description)
    stock = max(product.stock, 0)
    price = Decimal(product.price)
    details = [
        f"Category: {category}.",
        f"Price: ₹{price:,.2f}.",
    ]
    if description:
        details.append(f"Description: {description}")
    if stock:
        details.append(f"Availability: In stock ({stock} units).")
    else:
        details.append("Availability: Out of stock.")

    return {
        "product_id": product.id,
        "doc_type": "product",
        "title": name,
        "content": "\n".join(details),
        "in_stock": stock > 0,
    }


def embed_knowledge_documents(
    documents: list[KnowledgeDocument],
) -> list[list[float]]:
    if not documents:
        return []

    settings = get_rag_settings()
    embedder = get_cached_embedding_model(settings.embedding_model)
    texts = [
        f"{document['title']}\n{document['content']}"
        for document in documents
    ]
    vectors = [
        vector.tolist()
        for vector in embedder.embed(texts)
    ]
    if len(vectors) != len(documents):
        raise RuntimeError(
            f"FastEmbed returned {len(vectors)} vectors for "
            f"{len(documents)} knowledge documents."
        )
    if any(len(vector) != settings.embedding_dimensions for vector in vectors):
        raise ValueError(
            f"{settings.embedding_model} must return "
            f"{settings.embedding_dimensions}-dimensional vectors."
        )
    return vectors


def sync_product_knowledge(product_id: int) -> None:
    db = SessionLocal()
    try:
        if db.get_bind().dialect.name == "postgresql":
            db.execute(
                text("SELECT pg_advisory_xact_lock(CAST(:lock_id AS BIGINT))"),
                {"lock_id": REFRESH_LOCK_ID},
            )

        product = db.get(Product, product_id)
        knowledge_rows = (
            db.query(ProductKnowledge)
            .filter(
                ProductKnowledge.product_id == product_id,
                ProductKnowledge.doc_type == "product",
            )
            .order_by(ProductKnowledge.id)
            .all()
        )

        if product is None:
            for knowledge in knowledge_rows:
                db.delete(knowledge)
            db.commit()
            return

        document = format_product(product)
        embedding = embed_knowledge_documents([document])[0]
        knowledge = knowledge_rows[0] if knowledge_rows else None
        if knowledge is None:
            knowledge = ProductKnowledge(**document, embedding=embedding)
            db.add(knowledge)
        else:
            knowledge.title = document["title"]
            knowledge.content = document["content"]
            knowledge.in_stock = document["in_stock"]
            knowledge.embedding = embedding

        for duplicate in knowledge_rows[1:]:
            db.delete(duplicate)

        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    finally:
        db.close()
