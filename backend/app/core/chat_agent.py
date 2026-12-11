import logging
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

from sqlalchemy.orm import Session, selectinload

from app.core.cart_service import format_cart_response
from app.core.chat_service import (
    SYSTEM_INSTRUCTION,
    ChatServiceError,
    contains_sensitive_credentials,
)
from app.core.customer_order_service import get_customer_orders
from app.core.local_llm_client import (
    LocalLLMProviderError,
    generate_local_reply,
)
from app.core.product_eligibility import public_products_query
from app.core.product_embeddings import (
    semantic_product_search_enabled,
)
from app.core.return_service import (
    RETURN_WINDOW,
    list_customer_return_requests,
)
from app.core.semantic_product_search import (
    product_context_for_chat,
    product_context_for_product,
    search_products_semantically,
)
from app.models import Cart, CartItem, Product, User, Wishlist
from app.schemas import (
    MAX_SEMANTIC_PRODUCT_PRICE,
    ProductResponse,
    SemanticProductSearchRequest,
)
from app.services import wishlist_service

logger = logging.getLogger(__name__)

_ORDER_INTENT = re.compile(
    r"\border\b|\borders\b|\bshipment\b|\bpackage\b|\btracking\b|"
    r"\btrack\s+(?:my|an?|the)\s+(?:order|package|shipment)\b|"
    r"\bwhere(?:'s| is)\s+my\s+(?:order|package)\b|"
    r"\bdelivery\s+status\b",
    re.IGNORECASE,
)
_CART_INTENT = re.compile(r"\b(?:cart|basket)\b", re.IGNORECASE)
_WISHLIST_INTENT = re.compile(
    r"\b(?:wishlist|wish list|saved items?)\b",
    re.IGNORECASE,
)
_RETURN_INTENT = re.compile(r"\b(?:return|refund)\b", re.IGNORECASE)
_PRODUCT_INTENT = re.compile(
    r"\b(?:product|products|item|items|buy|shop|find|search|recommend|"
    r"suggest|looking for|show me|stock|in stock|out of stock|unavailable|"
    r"available|availability|price|under|below|budget|need|want|sell)\b|"
    r"\bdo you have\b|\bis there\b|\bare there\b",
    re.IGNORECASE,
)
_PRODUCT_FOLLOW_UP = re.compile(
    r"^\s*(?:show|find|search|recommend|suggest|more|similar|those|"
    r"details?|specifications?|which one|what about|and|yes|no)\b",
    re.IGNORECASE,
)
_ORDER_ID = re.compile(
    r"\border(?:\s*(?:number|no\.?|id|#))?\s*#?\s*(\d{1,12})\b",
    re.IGNORECASE,
)
_PRODUCT_ID = re.compile(
    r"\b(?:product|item)(?:\s+(?:details?|specifications?))?\s*"
    r"(?:(?:id|number|no\.?)\s*)?#?\s*(\d{1,12})\b",
    re.IGNORECASE,
)
_PRODUCT_AVAILABILITY_INTENT = re.compile(
    r"\b(?:availability|available|stock|in stock|out of stock|"
    r"unavailable)\b",
    re.IGNORECASE,
)
_PRICE_RANGE = re.compile(
    r"\b(?:between|from)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)"
    r"\s*(?:and|to|-)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)",
    re.IGNORECASE,
)
_MAX_PRICE = re.compile(
    r"\b(?:under|below|less than|up to|at most|max(?:imum)?|"
    r"budget(?:\s+of)?)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)",
    re.IGNORECASE,
)
_MIN_PRICE = re.compile(
    r"\b(?:over|above|more than|at least|min(?:imum)?)\s*"
    r"(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)",
    re.IGNORECASE,
)
_OUT_OF_STOCK = re.compile(
    r"\b(?:out of stock|unavailable|not available)\b",
    re.IGNORECASE,
)


@dataclass
class RetrievedChatContext:
    product_context: list[dict[str, object]] | None = None
    products: list[ProductResponse] = field(default_factory=list)
    business_context: dict[str, object] | None = None
    customer_context: dict[str, object] | None = None


def _has_product_intent(message: str) -> bool:
    return bool(_PRODUCT_INTENT.search(message))


def _intents(
    message: str,
    history: list[dict[str, str]],
) -> set[str]:
    intents = set()
    if _ORDER_INTENT.search(message):
        intents.add("orders")
    if _CART_INTENT.search(message):
        intents.add("cart")
    if _WISHLIST_INTENT.search(message):
        intents.add("wishlist")
    if _RETURN_INTENT.search(message):
        intents.add("returns")
    if _has_product_intent(message):
        intents.add("products")
    elif _PRODUCT_FOLLOW_UP.search(message):
        previous_user_message = next(
            (
                item["content"]
                for item in reversed(history)
                if item.get("role") == "user"
            ),
            "",
        )
        if _has_product_intent(previous_user_message):
            intents.add("products")
    return intents


def _parse_price(value: str) -> Decimal | None:
    try:
        price = Decimal(value.replace(",", ""))
    except InvalidOperation:
        return None
    if (
        not price.is_finite()
        or price < 0
        or price > MAX_SEMANTIC_PRODUCT_PRICE
    ):
        return None
    return price


def _product_filters(db: Session, message: str) -> dict[str, object]:
    filters: dict[str, object] = {
        "in_stock": not bool(_OUT_OF_STOCK.search(message)),
    }
    normalized_message = message.casefold()
    categories = (
        public_products_query(db)
        .with_entities(Product.category)
        .distinct()
        .limit(100)
        .all()
    )
    matches = [
        category
        for (category,) in categories
        if isinstance(category, str)
        and category.strip()
        and category.casefold() in normalized_message
    ]
    if matches:
        filters["category"] = max(matches, key=len)

    range_match = _PRICE_RANGE.search(message)
    if range_match:
        minimum = _parse_price(range_match.group(1))
        maximum = _parse_price(range_match.group(2))
        if minimum is not None and maximum is not None and minimum <= maximum:
            filters["min_price"] = minimum
            filters["max_price"] = maximum
    else:
        maximum_match = _MAX_PRICE.search(message)
        minimum_match = _MIN_PRICE.search(message)
        if maximum_match:
            maximum = _parse_price(maximum_match.group(1))
            if maximum is not None:
                filters["max_price"] = maximum
        if minimum_match:
            minimum = _parse_price(minimum_match.group(1))
            if minimum is not None:
                filters["min_price"] = minimum
    if (
        "min_price" in filters
        and "max_price" in filters
        and filters["min_price"] > filters["max_price"]
    ):
        filters.pop("min_price")
        filters.pop("max_price")
    return filters


def _order_context(
    db: Session,
    customer: User,
    message: str,
) -> dict[str, object]:
    order_id_match = _ORDER_ID.search(message)
    order_id = int(order_id_match.group(1)) if order_id_match else None
    orders = get_customer_orders(
        db,
        customer.id,
        order_id=order_id,
        limit=None if order_id is not None else 5,
    )
    return {
        "tool": (
            "get_order_status"
            if order_id is not None
            else "get_authenticated_user_orders"
        ),
        "requested_order_id": order_id,
        "orders": [
            {
                "id": order.id,
                "status": order.status,
                "payment_status": order.payment_status,
                "created_at": order.created_at.isoformat(),
                "delivered_at": (
                    order.delivered_at.isoformat()
                    if order.delivered_at
                    else None
                ),
                "total_amount": str(order.total_amount),
                "items": [
                    {
                        "product_name": item.product_name,
                        "quantity": item.quantity,
                        "unit_price": str(item.unit_price),
                    }
                    for item in order.items[:10]
                ],
                "status_events": [
                    {
                        "status": event.new_status,
                        "created_at": event.created_at.isoformat(),
                    }
                    for event in order.status_events[-5:]
                ],
            }
            for order in orders
        ],
    }


def _cart_context(db: Session, customer: User) -> dict[str, object]:
    cart = (
        db.query(Cart)
        .options(
            selectinload(Cart.items).joinedload(CartItem.product),
        )
        .filter(Cart.user_id == customer.id)
        .first()
    )
    if cart is None:
        return {
            "tool": "get_cart_summary",
            "items": [],
            "total_amount": "0.00",
        }

    formatted = format_cart_response(cart)
    return {
        "tool": "get_cart_summary",
        "items": [
            {
                "product_id": item["product_id"],
                "product_name": item["product_name"],
                "quantity": item["quantity"],
                "unit_price": str(item["unit_price"]),
                "line_total": str(item["line_total"]),
            }
            for item in formatted["items"][:20]
        ],
        "total_amount": str(formatted["total_amount"]),
    }


def _wishlist_context(db: Session, customer: User) -> dict[str, object]:
    wishlist = (
        db.query(Wishlist)
        .filter(
            Wishlist.user_id == customer.id,
            Wishlist.is_default.is_(True),
        )
        .first()
    )
    if wishlist is None:
        return {"type": "wishlist", "items": []}

    detail = wishlist_service.get_customer_wishlist(
        db,
        customer,
        wishlist.id,
        page=1,
        page_size=20,
    )
    items = []
    for item in detail["items"]:
        product = item["product"]
        if product is not None:
            items.append(
                {
                    "product_id": product.id,
                    "name": product.name,
                    "category": product.category,
                    "price": str(product.price),
                    "stock": product.stock,
                }
            )
    return {
        "type": "wishlist",
        "name": detail["name"],
        "items": items,
    }


def _return_policy_context() -> dict[str, object]:
    return {
        "tool": "get_return_information",
        "return_policy": {
            "eligible_payment_status": "paid",
            "eligible_order_status": "delivered",
            "return_window_days": RETURN_WINDOW.days,
            "return_window_starts": "delivery",
            "approved_return_refund_scope": "full_order",
        }
    }


def _customer_return_context(
    db: Session,
    customer: User,
    message: str,
) -> dict[str, object]:
    order_id_match = _ORDER_ID.search(message)
    order_id = int(order_id_match.group(1)) if order_id_match else None
    requests = list_customer_return_requests(
        db,
        customer.id,
        order_id=order_id,
        limit=5,
    )
    return {
        "tool": "get_return_information",
        "requests": [
            {
                "id": request["id"],
                "order_id": request["order_id"],
                "status": request["status"],
                "created_at": request["created_at"].isoformat(),
                "updated_at": request["updated_at"].isoformat(),
                "decided_at": (
                    request["decided_at"].isoformat()
                    if request["decided_at"]
                    else None
                ),
                "rejection_reason": request["rejection_reason"],
            }
            for request in requests
        ],
    }


def retrieve_chat_context(
    db: Session,
    current_user: User,
    message: str,
    history: list[dict[str, str]],
) -> RetrievedChatContext:
    intents = _intents(message, history)
    context = RetrievedChatContext()

    if "returns" in intents:
        context.business_context = _return_policy_context()

    if "products" in intents:
        product_id_match = _PRODUCT_ID.search(message)
        if product_id_match:
            product_id = int(product_id_match.group(1))
            tool = (
                "check_product_availability"
                if _PRODUCT_AVAILABILITY_INTENT.search(message)
                else "get_product_details"
            )
            product = (
                public_products_query(db)
                .filter(Product.id == product_id)
                .first()
            )
            if product is None:
                context.product_context = [
                    {
                        "tool": tool,
                        "found": False,
                        "product_id": product_id,
                    }
                ]
            else:
                product_response = ProductResponse.model_validate(product)
                context.products = [product_response]
                context.product_context = [
                    product_context_for_product(
                        product_response,
                        tool=tool,
                    )
                ]
        elif semantic_product_search_enabled():
            filters = _product_filters(db, message)
            results = search_products_semantically(
                db,
                SemanticProductSearchRequest(query=message, **filters),
            )
            context.product_context = product_context_for_chat(results)
            context.products = [match.product for match in results.items]

    if current_user.role != "customer":
        return context

    customer_contexts = []
    if "orders" in intents:
        customer_contexts.append(
            _order_context(db, current_user, message)
        )
    if "cart" in intents:
        customer_contexts.append(_cart_context(db, current_user))
    if "wishlist" in intents:
        customer_contexts.append(_wishlist_context(db, current_user))
    if "returns" in intents:
        customer_contexts.append(
            _customer_return_context(db, current_user, message)
        )

    if customer_contexts:
        context.customer_context = {"account_data": customer_contexts}
    return context


def _local_error(error: LocalLLMProviderError) -> ChatServiceError:
    if error.category == "timeout":
        return ChatServiceError(
            504,
            "The assistant took too long to respond. Please try again.",
        )
    if error.category == "empty_response":
        return ChatServiceError(
            502,
            "The assistant did not return a usable response.",
        )
    if error.http_status in {401, 403, 404, 429}:
        return ChatServiceError(
            503,
            "The assistant is temporarily unavailable.",
        )
    if error.category in {"invalid_response", "http_error"}:
        return ChatServiceError(
            502,
            "The assistant could not generate a response.",
        )
    return ChatServiceError(
        503,
        "The assistant is temporarily unavailable.",
    )


async def generate_assistant_reply(
    history: list[dict[str, str]],
    *,
    product_context: list[dict[str, object]] | None = None,
    business_context: dict[str, object] | None = None,
    customer_context: dict[str, object] | None = None,
) -> str:
    if any(
        contains_sensitive_credentials(message["content"])
        for message in history
    ):
        raise ChatServiceError(
            400,
            "Remove passwords, access tokens, API keys, and payment details before sending.",
        )

    try:
        reply = await generate_local_reply(
            history,
            SYSTEM_INSTRUCTION,
            product_context=product_context,
            business_context=business_context,
            customer_context=customer_context,
        )
    except LocalLLMProviderError as error:
        logger.warning(
            "Local chat provider failed category=%s",
            error.category,
        )
        raise _local_error(error) from None

    logger.info("Chat request completed provider=local")
    return reply
