import asyncio
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import ANY, AsyncMock, Mock, patch

from app.core.chat_agent import (
    _intents,
    generate_assistant_reply,
    retrieve_chat_context,
)
from app.core.chat_service import ChatServiceError
from app.core.local_llm_client import LocalLLMProviderError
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
        product = self.make_product()
        search_result = SimpleNamespace(
            items=[SimpleNamespace(product=product)],
        )
        product_context = [
            {
                "id": 5,
                "name": "Travel laptop",
                "price": "950.00",
                "stock": 3,
            }
        ]
        user = SimpleNamespace(id=12, role="customer")

        with (
            patch(
                "app.core.chat_agent.semantic_product_search_enabled",
                return_value=True,
            ),
            patch(
                "app.core.chat_agent.public_products_query",
                return_value=query,
            ),
            patch(
                "app.core.chat_agent.search_products_semantically",
                return_value=search_result,
            ) as search,
            patch(
                "app.core.chat_agent.product_context_for_chat",
                return_value=product_context,
            ),
        ):
            context = retrieve_chat_context(
                Mock(),
                user,
                "Recommend an Electronics laptop between ₹500 and ₹1,000",
                [],
            )

        request = search.call_args.args[1]
        self.assertEqual(request.category, "Electronics")
        self.assertEqual(request.min_price, Decimal("500"))
        self.assertEqual(request.max_price, Decimal("1000"))
        self.assertTrue(request.in_stock)
        self.assertEqual(context.products, [product])
        self.assertEqual(context.product_context, product_context)

    def test_exact_product_details_use_public_product_records(self):
        query = Mock()
        query.filter.return_value = query
        query.first.return_value = self.make_product()
        user = SimpleNamespace(id=12, role="customer")

        with patch(
            "app.core.chat_agent.public_products_query",
            return_value=query,
        ) as public_query, patch(
            "app.core.chat_agent.semantic_product_search_enabled",
        ) as semantic_enabled:
            context = retrieve_chat_context(
                Mock(),
                user,
                "Show details for product #5",
                [],
            )

        public_query.assert_called_once()
        semantic_enabled.assert_not_called()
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
