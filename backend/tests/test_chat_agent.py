import asyncio
import os
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import ANY, AsyncMock, Mock, patch

from app.core.chat_agent import (
    INSUFFICIENT_EVIDENCE_REPLY,
    _intents,
    generate_assistant_reply,
    retrieve_chat_context,
)
from app.core.chat_service import ChatServiceError
from app.core.hybrid_rag import HybridSearchHit
from app.core.local_llm_client import LocalLLMProviderError
from app.models import Product
from app.schemas import ProductResponse


class ChatAgentTests(unittest.TestCase):
    def make_product(self):
        return ProductResponse(
            id=5,
            name="Travel laptop",
            description="Lightweight laptop",
            price=Decimal("950.00"),
            stock=3,
            category="Electronics",
            vendor_id=9,
            image_url=None,
        )

    def test_selects_read_only_shopping_and_account_intents(self):
        self.assertIn(
            "products",
            _intents("Recommend a laptop under 1000", []),
        )
        self.assertIn("orders", _intents("Track order 123", []))
        self.assertIn("cart", _intents("What is in my cart?", []))
        self.assertIn("wishlist", _intents("Show my wishlist", []))
        self.assertIn(
            "products",
            _intents(
                "Show me more",
                [{"role": "user", "content": "Find a travel laptop"}],
            ),
        )

    def test_product_tool_applies_catalog_filters_and_returns_grounded_rows(self):
        query = Mock()
        query.with_entities.return_value = query
        query.distinct.return_value = query
        query.limit.return_value = query
        query.all.return_value = [("Electronics",)]
        product_model = Product(
            id=5,
            name="Travel laptop",
            description="Lightweight laptop",
            price=Decimal("950.00"),
            stock=3,
            category="Electronics",
            vendor_id=9,
            image_url=None,
        )
        hybrid_hit = HybridSearchHit(
            knowledge_id=10,
            doc_type="product",
            product_id=5,
            title="Travel laptop",
            content="Category: Electronics.\nPrice: ₹950.00.",
            in_stock=True,
            vector_score=0.88,
            keyword_score=0.72,
            rrf_score=0.95,
            hybrid_score=0.89,
            retrieval_channels=("vector", "keyword"),
            product=product_model,
        )
        user = SimpleNamespace(id=12, role="customer")

        with (
            patch(
                "app.core.chat_agent.public_products_query",
                return_value=query,
            ),
            patch(
                "app.core.chat_agent.search_hybrid_knowledge",
                return_value=[hybrid_hit],
            ) as search,
        ):
            context = retrieve_chat_context(
                Mock(),
                user,
                "Recommend an Electronics laptop between ₹500 and ₹1,000",
                [],
            )

        self.assertEqual(search.call_args.kwargs["doc_types"], ("product",))
        self.assertEqual(search.call_args.kwargs["category"], "Electronics")
        self.assertEqual(search.call_args.kwargs["min_price"], Decimal("500"))
        self.assertEqual(search.call_args.kwargs["max_price"], Decimal("1000"))
        self.assertTrue(search.call_args.kwargs["in_stock"])
        self.assertEqual([item.id for item in context.products], [5])
        self.assertEqual(context.citations[0].source_id, "S1")
        self.assertEqual(
            context.citations[0].retrieval_channels,
            ["vector", "keyword"],
        )
        self.assertEqual(context.knowledge_context[0]["source_id"], "S1")
        self.assertEqual(
            context.product_context[0]["tool"],
            "hybrid_rag_search",
        )

    def test_exact_product_details_use_public_product_records(self):
        query = Mock()
        query.filter.return_value = query
        query.first.return_value = self.make_product()
        user = SimpleNamespace(id=12, role="customer")

        with patch(
            "app.core.chat_agent.public_products_query",
            return_value=query,
        ) as public_query, patch(
            "app.core.chat_agent.search_hybrid_knowledge",
        ) as hybrid_search:
            context = retrieve_chat_context(
                Mock(),
                user,
                "Show details for product #5",
                [],
            )

        public_query.assert_called_once()
        hybrid_search.assert_not_called()
        self.assertEqual(context.products[0].id, 5)
        self.assertEqual(context.product_context[0]["tool"], "get_product_details")
        self.assertTrue(context.product_context[0]["found"])
        self.assertEqual(context.product_context[0]["price"], "950.0")

    def test_exact_availability_check_reports_missing_public_product(self):
        query = Mock()
        query.filter.return_value = query
        query.first.return_value = None

        with patch(
            "app.core.chat_agent.public_products_query",
            return_value=query,
        ):
            context = retrieve_chat_context(
                Mock(),
                SimpleNamespace(id=12, role="customer"),
                "Is product 999 available?",
                [],
            )

        self.assertEqual(
            context.product_context,
            [
                {
                    "tool": "check_product_availability",
                    "found": False,
                    "product_id": 999,
                }
            ],
        )
        self.assertEqual(context.products, [])

    def test_exact_availability_check_reports_database_stock(self):
        product = self.make_product().model_copy(update={"stock": 0})
        query = Mock()
        query.filter.return_value = query
        query.first.return_value = product

        with patch(
            "app.core.chat_agent.public_products_query",
            return_value=query,
        ):
            context = retrieve_chat_context(
                Mock(),
                SimpleNamespace(id=12, role="customer"),
                "Check stock for product #5",
                [],
            )

        self.assertEqual(
            context.product_context[0]["tool"],
            "check_product_availability",
        )
        self.assertEqual(context.product_context[0]["availability"], "out_of_stock")
        self.assertEqual(context.product_context[0]["stock"], 0)

    def test_return_context_uses_existing_policy_and_owned_requests(self):
        request = {
            "id": 8,
            "order_id": 55,
            "status": "refund_pending",
            "created_at": datetime(2025, 1, 1, tzinfo=timezone.utc),
            "updated_at": datetime(2025, 1, 2, tzinfo=timezone.utc),
            "decided_at": None,
            "rejection_reason": None,
            "details": "must not be included",
            "payment_refund": {"id": 91},
        }
        with (
            patch(
                "app.core.chat_agent.search_hybrid_knowledge",
                return_value=[],
            ),
            patch(
                "app.core.chat_agent.list_customer_return_requests",
                return_value=[request],
            ) as list_requests,
            patch(
                "app.core.chat_agent.get_customer_orders",
                return_value=[],
            ) as get_orders,
        ):
            context = retrieve_chat_context(
                Mock(),
                SimpleNamespace(id=12, role="customer"),
                "What is my return status for order 55?",
                [],
            )

        list_requests.assert_called_once_with(
            ANY,
            12,
            order_id=55,
            limit=5,
        )
        get_orders.assert_called_once_with(ANY, 12, order_id=55, limit=None)
        self.assertEqual(
            context.business_context["return_policy"],
            {
                "eligible_payment_status": "paid",
                "eligible_order_status": "delivered",
                "return_window_days": 7,
                "return_window_starts": "delivery",
                "approved_return_refund_scope": "full_order",
            },
        )
        account_context = context.customer_context["account_data"][-1]
        self.assertEqual(
            account_context["requests"][0]["status"],
            "refund_pending",
        )
        self.assertNotIn("details", str(account_context))
        self.assertNotIn("payment_refund", str(account_context))

    def test_local_failure_returns_safe_error_without_provider_fallback(self):
        with (
            patch(
                "app.core.chat_agent.generate_local_reply",
                new_callable=AsyncMock,
                side_effect=LocalLLMProviderError("unavailable"),
            ) as local,
            self.assertLogs("app.core.chat_agent", level="WARNING"),
        ):
            with self.assertRaises(ChatServiceError) as error:
                asyncio.run(
                    generate_assistant_reply(
                        [{"role": "user", "content": "Find a laptop"}],
                    )
                )

        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(
            error.exception.detail,
            "The assistant is temporarily unavailable.",
        )
        local.assert_awaited_once()

    def test_local_provider_receives_business_and_customer_context(self):
        with patch(
            "app.core.chat_agent.generate_local_reply",
            new_callable=AsyncMock,
            return_value="Grounded answer.",
        ) as local:
            reply = asyncio.run(
                generate_assistant_reply(
                    [{"role": "user", "content": "What is my return status?"}],
                    business_context={"return_window_days": 7},
                    customer_context={"account_data": [{"status": "pending"}]},
                )
            )

        self.assertEqual(reply, "Grounded answer.")
        self.assertEqual(
            local.call_args.kwargs["business_context"],
            {"return_window_days": 7},
        )
        self.assertEqual(
            local.call_args.kwargs["customer_context"],
            {"account_data": [{"status": "pending"}]},
        )

    def test_sensitive_past_messages_are_rejected_before_local_request(self):
        with patch(
            "app.core.chat_agent.generate_local_reply",
            new_callable=AsyncMock,
        ) as local:
            with self.assertRaises(ChatServiceError) as error:
                asyncio.run(
                    generate_assistant_reply(
                        [
                            {
                                "role": "user",
                                "content": "Earlier API_KEY=not-a-key",
                            },
                            {"role": "user", "content": "Continue"},
                        ]
                    )
                )

        self.assertEqual(error.exception.status_code, 400)
        local.assert_not_called()

    def test_insufficient_evidence_returns_grounded_fallback_without_llm_call(self):
        with patch(
            "app.core.chat_agent.generate_local_reply",
            new_callable=AsyncMock,
        ) as local:
            reply = asyncio.run(
                generate_assistant_reply(
                    [{"role": "user", "content": "Do you sell submarines?"}],
                    insufficient_evidence=True,
                )
            )

        self.assertEqual(reply, INSUFFICIENT_EVIDENCE_REPLY)
        local.assert_not_called()

    def test_extractive_fallback_mode_returns_cited_summary_when_llm_offline(self):
        with (
            patch.dict(os.environ, {"RAG_LLM_FALLBACK_MODE": "extractive"}, clear=False),
            patch(
                "app.core.chat_agent.generate_local_reply",
                new_callable=AsyncMock,
                side_effect=LocalLLMProviderError("unavailable"),
            ),
        ):
            reply = asyncio.run(
                generate_assistant_reply(
                    [{"role": "user", "content": "Shipping cost?"}],
                    knowledge_context=[
                        {
                            "source_id": "S1",
                            "title": "Shipping and Delivery",
                            "content": "Standard delivery is ₹49 below ₹499.",
                        }
                    ],
                )
            )

        self.assertIn("[S1] Shipping and Delivery", reply)
        self.assertIn("₹49", reply)

    def test_extractive_fallback_mode_handles_small_talk_and_orders(self):
        with (
            patch.dict(os.environ, {"RAG_LLM_FALLBACK_MODE": "extractive"}, clear=False),
            patch(
                "app.core.chat_agent.generate_local_reply",
                new_callable=AsyncMock,
                side_effect=LocalLLMProviderError("unavailable"),
            ),
        ):
            greeting = asyncio.run(
                generate_assistant_reply(
                    [{"role": "user", "content": "Hi"}],
                    is_small_talk_query=True,
                )
            )
            order_reply = asyncio.run(
                generate_assistant_reply(
                    [{"role": "user", "content": "Where is my order?"}],
                    customer_context={
                        "account_data": [
                            {
                                "tool": "get_authenticated_user_orders",
                                "orders": [
                                    {
                                        "id": 42,
                                        "status": "shipped",
                                        "total_amount": "999.00",
                                    }
                                ],
                            }
                        ]
                    },
                )
            )

        self.assertIn("Hi!", greeting)
        self.assertIn("Order #42 (shipped, ₹999.00)", order_reply)
