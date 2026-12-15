import logging
import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol, Sequence

from fastembed import TextEmbedding
from sqlalchemy.orm import Session

from app.models import ProductKnowledge

EMBEDDING_MODEL = "BAAI/bge-small-en-v1.5"
MAX_RESULTS = 5
MAX_COSINE_DISTANCE = 0.55
MAX_SPECIFIC_COSINE_DISTANCE = 0.38
PRODUCT_TIE_DISTANCE = 0.05
logger = logging.getLogger(__name__)

_POLICY_QUERY = re.compile(
    r"\b(?:policy|policies|shipping|delivery|return|refund|payment|"
    r"razorpay|upi|support)\b",
    re.IGNORECASE,
)
_NAVIGATION_QUERY = re.compile(
    r"\b(?:website|site|navigation|menu|button|buttons|page|pages|"
    r"cart|checkout|order|orders|track|tracking|cancel|cancellation|"
    r"wishlist|wishlists|account|profile|address|addresses|login|"
    r"sign\s*in|logout|log\s*out|notifications|buy\s*now|add\s+to\s+cart|"
    r"pay\s*now|request\s+a\s+return|where\s+(?:is|can|do)|"
    r"how\s+(?:do|can|should)\s+i)\b",
    re.IGNORECASE,
)
_BROWSE_QUERY = re.compile(
    r"\b(?:show|list|browse|display|see|find)\s+"
    r"(?:(?:me|all|available|your|the|current)\s+)*"
    r"(?:products?|items?|catalog(?:ue)?)\b|"
    r"\bwhat\s+(?:do\s+you\s+sell|products?\s+do\s+you\s+have|"
    r"items?\s+do\s+you\s+have)\b|"
    r"\b(?:all|available)\s+(?:of\s+)?(?:your\s+)?"
    r"(?:products?|items?)\b",
    re.IGNORECASE,
)
_SMALL_TALK = re.compile(
    r"^(?:hi|hello|hey|good\s+morning|good\s+afternoon|good\s+evening|"
    r"thanks?|thank\s+you|how\s+are\s+you|what'?s\s+up)"
    r"(?:\s+there)?[.!?,\s]*$",
    re.IGNORECASE,
)
_PRODUCT_DETAILS_QUERY = re.compile(
    r"\b(?:details?|specs?|specifications?|features?|description|"
    r"tell\s+me\s+about|more\s+about)\b",
    re.IGNORECASE,
)
_PRICE = re.compile(r"Price:\s*(₹[\d,]+(?:\.\d{2})?)", re.IGNORECASE)
_DESCRIPTION = re.compile(r"(?:^|\n)Description:\s*([^\n]+)", re.IGNORECASE)
_AFFIRMATIVE_REPLIES = {
    "yes",
    "yeah",
    "yep",
    "sure",
    "ok",
    "okay",
    "please",
    "go ahead",
}
_NEGATIVE_REPLIES = {
    "no",
    "nope",
    "nah",
    "not right now",
    "nothing else",
}


class ChatHistoryEntry(Protocol):
    role: str
    content: str


@dataclass(frozen=True)
class KnowledgeMatch:
    document: ProductKnowledge
    cosine_distance: float


@lru_cache(maxsize=1)
def _get_embedder() -> TextEmbedding:
    return TextEmbedding(model_name=EMBEDDING_MODEL)


def is_small_talk(query: str) -> bool:
    return _SMALL_TALK.fullmatch(" ".join(query.split())) is not None


def _is_browse_query(query: str) -> bool:
    return _BROWSE_QUERY.search(query) is not None


def _expected_document_type(query: str) -> str:
    if _POLICY_QUERY.search(query) or _NAVIGATION_QUERY.search(query):
        return "policy"
    return "product"


def search_product_knowledge(
    db: Session,
    query: str,
) -> list[KnowledgeMatch]:
    normalized_query = " ".join(query.split())
    if not normalized_query:
        raise ValueError("Search query must not be empty.")

    query_vectors = _get_embedder().embed([normalized_query])
    query_vector = next(query_vectors, None)
    if query_vector is None:
        raise RuntimeError("FastEmbed returned no vector for the query.")
    embedding = query_vector.tolist()

    document_type = _expected_document_type(normalized_query)
    result_limit = (
        MAX_RESULTS
        if document_type == "policy" or _is_browse_query(normalized_query)
        else 2
    )
    distance = ProductKnowledge.embedding.cosine_distance(embedding)
    query_statement = db.query(ProductKnowledge, distance).filter(
        ProductKnowledge.doc_type == document_type
    )
    if document_type == "product" and _is_browse_query(normalized_query):
        query_statement = query_statement.filter(
            ProductKnowledge.in_stock.is_(True)
        )
    rows = query_statement.order_by(distance.asc()).limit(result_limit).all()
    if rows:
        logger.debug(
            "Product knowledge top candidate title=%r cosine_distance=%.4f",
            rows[0][0].title,
            float(rows[0][1]),
        )
    return [
        KnowledgeMatch(document=document, cosine_distance=float(cosine_distance))
        for document, cosine_distance in rows
    ]


def _product_price(document: ProductKnowledge) -> str:
    match = _PRICE.search(document.content)
    return match.group(1) if match else "price unavailable"


def _product_highlight(document: ProductKnowledge) -> str | None:
    match = _DESCRIPTION.search(document.content)
    if match is None:
        return None

    description = re.split(r"(?<=[.!?])\s+", match.group(1).strip(), maxsplit=1)[0]
    words = description.split()
    if len(words) > 14:
        highlight_words = words[:14]
        while highlight_words and highlight_words[-1].lower().strip(",") in {
            "a",
            "and",
            "by",
            "for",
            "in",
            "of",
            "or",
            "that",
            "the",
            "to",
            "with",
        }:
            highlight_words.pop()
        description = " ".join(highlight_words).rstrip(",.;:") + "…"
    return description or None


def _product_summary(document: ProductKnowledge) -> str:
    stock_status = "In stock" if document.in_stock else "Out of stock"
    return f"{document.title} — {_product_price(document)} ({stock_status})"


def _policy_follow_up(message: str, document: ProductKnowledge) -> str:
    prompt_context = f"{message} {document.title}".lower()
    if re.search(r"\b(?:order|orders|track|tracking|cancel|cancellation)\b", prompt_context):
        return (
            "Would you like to check our return and refund policy, "
            "or browse available products?"
        )
    if re.search(
        r"\b(?:cart|checkout|payment|payments|razorpay|upi)\b",
        prompt_context,
    ):
        return "Need help tracking an order or browsing products?"
    return (
        "Would you like help with anything else, like orders, returns, "
        "or available products?"
    )


def _confirmation_reply_kind(message: str) -> str | None:
    normalized = re.sub(r"[^\w\s]", "", message.casefold())
    normalized = " ".join(normalized.split())
    if normalized in _NEGATIVE_REPLIES:
        return "negative"
    if normalized in _AFFIRMATIVE_REPLIES:
        return "affirmative"
    return None


def _last_assistant_message(history: Sequence[ChatHistoryEntry]) -> str | None:
    for entry in reversed(history):
        if entry.role == "assistant":
            return entry.content
    return None


def _affirmative_follow_up_intent(message: str) -> str | None:
    if "?" not in message:
        return None
    normalized = message.casefold()
    if re.search(r"\b(?:full details|full specs|specifications?)\b", normalized):
        return "product_details"
    if re.search(r"\b(?:returns?|refunds?)\b", normalized):
        return "returns"
    if re.search(r"\b(?:browse|available products|other products)\b", normalized):
        return "browse"
    return None


def resolve_confirmation_response(
    db: Session,
    message: str,
    history: Sequence[ChatHistoryEntry],
) -> tuple[str, int] | None:
    reply_kind = _confirmation_reply_kind(message)
    if reply_kind == "negative":
        return (
            "Got it! Let me know anytime if you need help with products, "
            "orders, or store policies.",
            0,
        )
    if reply_kind != "affirmative":
        return None

    last_assistant_message = _last_assistant_message(history)
    follow_up_intent = (
        _affirmative_follow_up_intent(last_assistant_message)
        if last_assistant_message
        else None
    )
    if follow_up_intent == "returns":
        matches = search_product_knowledge(db, "return and refund policy")
        return generate_grounded_response("return policy", matches)
    if follow_up_intent == "browse":
        matches = search_product_knowledge(db, "Show available products")
        return generate_grounded_response("Show available products", matches)
    if follow_up_intent == "product_details":
        title_match = re.match(
            r"^\s*(.+?)\s+—\s+₹",
            last_assistant_message or "",
        )
        if title_match is not None:
            document = (
                db.query(ProductKnowledge)
                .filter(
                    ProductKnowledge.doc_type == "product",
                    ProductKnowledge.title == title_match.group(1).strip(),
                )
                .first()
            )
            if document is not None:
                return (
                    f"{document.content}\n\n"
                    "Would you like to see other products?",
                    1,
                )

    return (
        "Sure! What would you like help with—browsing products, checking "
        "order or shipping info, or returns?",
        0,
    )


def generate_grounded_response(
    message: str,
    matches: list[KnowledgeMatch],
) -> tuple[str, int]:
    normalized_message = " ".join(message.split())
    if is_small_talk(normalized_message):
        if re.match(r"^(?:thanks?|thank\s+you)\b", normalized_message, re.I):
            return "You're welcome! I can help with products or your Sarvify account.", 0
        return "Hi! I can help you find products or navigate your Sarvify account.", 0

    expected_type = _expected_document_type(normalized_message)
    is_browse = expected_type == "product" and _is_browse_query(normalized_message)
    cutoff = MAX_COSINE_DISTANCE if is_browse else MAX_SPECIFIC_COSINE_DISTANCE
    relevant_matches = sorted(
        (
            match
            for match in matches
            if match.document.doc_type == expected_type
            and match.cosine_distance <= cutoff
        ),
        key=lambda match: match.cosine_distance,
    )
    if not relevant_matches:
        if expected_type == "policy":
            return (
                "I couldn't find a matching guide or policy in the available "
                "information. I can still help with products, cart and "
                "checkout, orders, shipping, or returns.",
                0,
            )
        return (
            "I couldn't find a close match for that item in the catalog. "
            "I can list the current catalog or help with cart, orders, "
            "shipping, or returns.",
            0,
        )

    if expected_type == "policy":
        document = relevant_matches[0].document
        return (
            f"{document.content}\n\n{_policy_follow_up(normalized_message, document)}",
            1,
        )

    if is_browse:
        selected = relevant_matches[:MAX_RESULTS]
        lines = [
            f"- {_product_summary(match.document)}"
            for match in selected
        ]
        lines.append("Which one would you like to know more about?")
        return "\n".join(lines), len(selected)

    selected = [relevant_matches[0]]
    if (
        len(relevant_matches) > 1
        and relevant_matches[1].cosine_distance
        - relevant_matches[0].cosine_distance
        <= PRODUCT_TIE_DISTANCE
    ):
        selected.append(relevant_matches[1])

    if len(selected) == 2:
        first = _product_summary(selected[0].document)
        second = _product_summary(selected[1].document)
        return (
            f"I found two close matches: {first} and {second}. "
            "Which one did you mean?",
            2,
        )

    document = selected[0].document
    summary = _product_summary(document)
    if _PRODUCT_DETAILS_QUERY.search(normalized_message):
        highlight = _product_highlight(document)
        if highlight:
            summary += f"; highlight: {highlight}"
    return (
        f"{summary}. Would you like full details on this item, "
        "or want to see other products?",
        1,
    )
