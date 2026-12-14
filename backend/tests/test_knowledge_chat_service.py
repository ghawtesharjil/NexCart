from types import SimpleNamespace
import unittest
from unittest.mock import ANY, Mock, patch

from app.services.chat_service import (
    KnowledgeMatch,
    generate_grounded_response,
    resolve_confirmation_response,
    search_product_knowledge,
)


class FakeVector:
    def tolist(self):
        return [0.25] * 384


class FakeEmbedder:
    def __init__(self):
        self.queries = []

    def embed(self, queries):
        self.queries.extend(queries)
        return iter([FakeVector()])


class KnowledgeChatServiceTests(unittest.TestCase):
    def test_specific_search_embeds_query_and_limits_to_two_candidates(self):
        document = SimpleNamespace(
            doc_type="product",
            title="Travel Laptop",
            content="In stock.",
            in_stock=True,
        )
        query = Mock()
        query.filter.return_value = query
        query.order_by.return_value = query
        query.limit.return_value = query
        query.all.return_value = [(document, 0.18)]
        db = Mock()
        db.query.return_value = query
        embedder = FakeEmbedder()

        with patch(
            "app.services.chat_service._get_embedder",
            return_value=embedder,
        ):
            matches = search_product_knowledge(db, "  travel laptop  ")

        self.assertEqual(embedder.queries, ["travel laptop"])
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0].document.title, "Travel Laptop")
        self.assertEqual(matches[0].cosine_distance, 0.18)
        filters = [str(item) for item in query.filter.call_args.args]
        self.assertIn("product_knowledge.doc_type = :doc_type_1", filters)
        self.assertFalse(any("in_stock" in item for item in filters))
        query.limit.assert_called_once_with(2)

    def test_navigation_search_targets_policy_rows(self):
        query = Mock()
        query.filter.return_value = query
        query.order_by.return_value = query
        query.limit.return_value = query
        query.all.return_value = []
        db = Mock()
        db.query.return_value = query

        with patch(
            "app.services.chat_service._get_embedder",
            return_value=FakeEmbedder(),
        ):
            search_product_knowledge(db, "Show available products")

        filter_calls = [
            str(item)
            for call in query.filter.call_args_list
            for item in call.args
        ]
        self.assertTrue(
            any("product_knowledge.doc_type = :doc_type_1" in item for item in filter_calls)
        )
        self.assertTrue(any("product_knowledge.in_stock IS true" in item for item in filter_calls))
        query.limit.assert_called_once_with(5)

    def test_specific_product_response_is_concise_and_uses_one_match(self):
        product = SimpleNamespace(
            doc_type="product",
            title="Logitech M331 Silent Plus Wireless Mouse",
            content=(
                "Category: Computer Accessories.\n"
                "Price: ₹1,299.00.\n"
                "Description: Quiet clicks reduce sound in shared workspaces.\n"
                "Availability: In stock (5 units)."
            ),
            in_stock=True,
        )
        nearby_product = SimpleNamespace(
            doc_type="product",
            title="Logitech USB Headset H390",
            content="Price: ₹2,100.00.",
            in_stock=True,
        )
        matches = [
            KnowledgeMatch(product, 0.26),
            KnowledgeMatch(nearby_product, 0.344),
        ]

        reply, sources_used = generate_grounded_response(
            "Tell me about the Logitech mouse",
            matches,
        )

        self.assertEqual(sources_used, 1)
        self.assertIn("Logitech M331 Silent Plus Wireless Mouse", reply)
        self.assertIn("₹1,299.00", reply)
        self.assertIn("In stock", reply)
        self.assertIn("Quiet clicks reduce sound", reply)
        self.assertIn(
            "Would you like full details on this item, or want to see other products?",
            reply,
        )
        self.assertNotIn("Logitech USB Headset H390", reply)
        self.assertNotIn("\n", reply)

    def test_natural_product_phrasing_matches_at_calibrated_distances(self):
        examples = (
            ("quiet wireless mouse", "Logitech Wireless Mouse", 0.37),
            (
                "mechanical keyboard with knob",
                "Kreo Mechanical Keyboard",
                0.38,
            ),
            ("bluetooth speaker", "Bluetooth Speaker", 0.36),
            ("USB headset", "Logitech USB Headset H390", 0.2),
        )

        for query, title, score in examples:
            with self.subTest(query=query):
                document = SimpleNamespace(
                    doc_type="product",
                    title=title,
                    content="Price: ₹1,000.00.",
                    in_stock=True,
                )

                reply, sources_used = generate_grounded_response(
                    query,
                    [KnowledgeMatch(document, score)],
                )

                self.assertEqual(sources_used, 1)
                self.assertIn(title, reply)
                self.assertIn("₹1,000.00", reply)
                self.assertIn("In stock", reply)

    def test_natural_order_navigation_query_matches_guide(self):
        guide = SimpleNamespace(
            doc_type="policy",
            title="Order History, Tracking, and Cancellation",
            content=(
                "1. Open My Orders and select View details. "
                "2. Select Cancel Order if it is available, then confirm."
            ),
            in_stock=True,
        )

        reply, sources_used = generate_grounded_response(
            "How do I cancel my order?",
            [KnowledgeMatch(guide, 0.37)],
        )

        self.assertEqual(sources_used, 1)
        self.assertIn(guide.content, reply)
        self.assertTrue(
            reply.endswith(
                "Would you like to check our return and refund policy, "
                "or browse available products?"
            )
        )

    def test_wishlist_navigation_query_uses_the_matching_guide(self):
        guide = SimpleNamespace(
            doc_type="policy",
            title="Wishlist Navigation and Saving",
            content=(
                "1. Open Wishlist or Saved items in the customer header. "
                "2. Use the heart button to save a product."
            ),
            in_stock=True,
        )

        reply, sources_used = generate_grounded_response(
            "Where is my wishlist?",
            [KnowledgeMatch(guide, 0.37)],
        )

        self.assertEqual(sources_used, 1)
        self.assertIn("Open Wishlist or Saved items", reply)
        self.assertIn("heart button", reply)
        self.assertTrue(
            reply.endswith(
                "Would you like help with anything else, like orders, "
                "returns, or available products?"
            )
        )

    def test_nearly_tied_specific_matches_return_only_two_candidates(self):
        first = SimpleNamespace(
            doc_type="product",
            title="Keyboard A",
            content="Price: ₹100.00.",
            in_stock=True,
        )
        second = SimpleNamespace(
            doc_type="product",
            title="Keyboard B",
            content="Price: ₹110.00.",
            in_stock=False,
        )
        third = SimpleNamespace(
            doc_type="product",
            title="Unrelated Speaker",
            content="Price: ₹200.00.",
            in_stock=True,
        )

        reply, sources_used = generate_grounded_response(
            "Price of the keyboard",
            [
                KnowledgeMatch(first, 0.2),
                KnowledgeMatch(second, 0.24),
                KnowledgeMatch(third, 0.8),
            ],
        )

        self.assertEqual(sources_used, 2)
        self.assertIn("Keyboard A", reply)
        self.assertIn("Keyboard B", reply)
        self.assertIn("Out of stock", reply)
        self.assertNotIn("Unrelated Speaker", reply)
        self.assertIn("Which one did you mean?", reply)
        self.assertNotIn("\n", reply)

    def test_specific_search_excludes_matches_outside_strict_distance_cutoff(self):
        examples = (
            ("Do you sell running shoes?", "Yoga Mat", 0.4876),
            ("laptop charger", "Logitech USB Headset H390", 0.3922),
            ("weather today", "Insulated Water Bottle", 0.5025),
        )

        for query, title, score in examples:
            with self.subTest(query=query):
                product = SimpleNamespace(
                    doc_type="product",
                    title=title,
                    content="Price: ₹100.00.",
                    in_stock=True,
                )
                reply, sources_used = generate_grounded_response(
                    query,
                    [KnowledgeMatch(product, score)],
                )

                self.assertEqual(sources_used, 0)
                self.assertNotIn(title, reply)
                self.assertIn("couldn't find a close match", reply)
                self.assertIn("current catalog", reply)
                self.assertIn("orders", reply)

    def test_policy_no_match_fallback_offers_grounded_next_steps(self):
        reply, sources_used = generate_grounded_response(
            "How do I cancel an unsupported request?",
            [],
        )

        self.assertEqual(sources_used, 0)
        self.assertIn("couldn't find a matching guide or policy", reply)
        self.assertIn("cart and checkout", reply)
        self.assertIn("shipping", reply)
        self.assertIn("returns", reply)

    def test_browse_response_is_a_compact_five_item_list(self):
        matches = [
            KnowledgeMatch(
                SimpleNamespace(
                    doc_type="product",
                    title=f"Product {index}",
                    content=(
                        f"Price: ₹{index * 100}.00.\n"
                        "Description: Verbose details that should not be shown."
                    ),
                    in_stock=index % 2 == 0,
                ),
                0.1 + index / 100,
            )
            for index in range(1, 7)
        ]

        reply, sources_used = generate_grounded_response(
            "Show available products",
            matches,
        )

        lines = reply.splitlines()
        self.assertEqual(sources_used, 5)
        self.assertEqual(len(lines), 6)
        self.assertTrue(all(line.startswith("- Product ") for line in lines[:5]))
        self.assertIn("₹100.00 (Out of stock)", lines[0])
        self.assertEqual(
            lines[-1],
            "Which one would you like to know more about?",
        )
        self.assertNotIn("Description:", reply)

    def test_missing_policy_is_reported_without_using_product_matches(self):
        product = SimpleNamespace(
            doc_type="product",
            title="Travel Laptop",
            content="In stock.",
            in_stock=True,
        )

        reply, sources_used = generate_grounded_response(
            "What is the shipping policy?",
            [KnowledgeMatch(product, 0.1)],
        )

        self.assertEqual(sources_used, 0)
        self.assertIn("couldn't find a matching", reply)
        self.assertIn("policy", reply)

    def test_navigation_query_returns_grounded_cart_instructions(self):
        guide = SimpleNamespace(
            doc_type="policy",
            title="Shopping Cart and Checkout",
            content=(
                "1. Open Shopping cart and choose Checkout. "
                "2. Enter a shipping address and select Place order."
            ),
            in_stock=True,
        )
        unrelated = SimpleNamespace(
            doc_type="policy",
            title="Shipping and Delivery",
            content="Delivery information.",
            in_stock=True,
        )

        reply, sources_used = generate_grounded_response(
            "Where is my cart and how do I checkout?",
            [
                KnowledgeMatch(guide, 0.19),
                KnowledgeMatch(unrelated, 0.4),
            ],
        )

        self.assertEqual(sources_used, 1)
        self.assertIn(guide.content, reply)
        self.assertTrue(
            reply.endswith("Need help tracking an order or browsing products?")
        )
        self.assertIn("Shopping cart", reply)
        self.assertIn("Place order", reply)
        self.assertNotIn("Delivery information", reply)

    def test_greeting_is_a_warm_zero_source_reply(self):
        reply, sources_used = generate_grounded_response("Thanks!", [])

        self.assertEqual(sources_used, 0)
        self.assertIn("You're welcome", reply)

    def test_affirmative_after_order_guide_retrieves_return_policy(self):
        guide = SimpleNamespace(
            doc_type="policy",
            title="Returns and Refunds",
            content="Approved refunds are handled through the original payment method.",
            in_stock=True,
        )
        history = [
            SimpleNamespace(
                role="assistant",
                content=(
                    "Open My Orders to track or cancel an order. Would you "
                    "like to check our return and refund policy, or browse "
                    "available products?"
                ),
            )
        ]

        with patch(
            "app.services.chat_service.search_product_knowledge",
            return_value=[KnowledgeMatch(guide, 0.2)],
        ) as search:
            reply, sources_used = resolve_confirmation_response(
                Mock(),
                "Yes!",
                history,
            )

        self.assertEqual(sources_used, 1)
        self.assertIn(guide.content, reply)
        search.assert_called_once_with(ANY, "return and refund policy")

    def test_negative_confirmation_closes_without_search(self):
        with patch(
            "app.services.chat_service.search_product_knowledge"
        ) as search:
            reply, sources_used = resolve_confirmation_response(
                Mock(),
                "No!!!",
                [],
            )

        self.assertEqual(sources_used, 0)
        self.assertIn("Got it!", reply)
        self.assertIn("Let me know anytime", reply)
        search.assert_not_called()

    def test_standalone_affirmative_asks_clarifying_question_without_search(self):
        with patch(
            "app.services.chat_service.search_product_knowledge"
        ) as search:
            reply, sources_used = resolve_confirmation_response(
                Mock(),
                "yes",
                [],
            )

        self.assertEqual(sources_used, 0)
        self.assertIn("What would you like help with", reply)
        self.assertIn("returns", reply)
        search.assert_not_called()

    def test_affirmative_after_browse_offer_uses_available_products(self):
        products = [
            KnowledgeMatch(
                SimpleNamespace(
                    doc_type="product",
                    title="In-stock product",
                    content="Price: ₹500.00.",
                    in_stock=True,
                ),
                0.2,
            )
        ]
        history = [
            SimpleNamespace(
                role="assistant",
                content="Would you like to browse available products?",
            )
        ]

        with patch(
            "app.services.chat_service.search_product_knowledge",
            return_value=products,
        ) as search:
            reply, sources_used = resolve_confirmation_response(
                Mock(),
                "sure",
                history,
            )

        self.assertEqual(sources_used, 1)
        self.assertIn("In-stock product", reply)
        search.assert_called_once_with(ANY, "Show available products")

    def test_affirmative_after_product_offer_returns_stored_product_details(self):
        product = SimpleNamespace(
            doc_type="product",
            title="Logitech M331 Mouse",
            content="Price: ₹1,299.00.\nDescription: Quiet clicks.",
        )
        query = Mock()
        query.filter.return_value = query
        query.first.return_value = product
        db = Mock()
        db.query.return_value = query
        history = [
            SimpleNamespace(
                role="assistant",
                content=(
                    "Logitech M331 Mouse — ₹1,299.00 (In stock). Would you "
                    "like full details on this item, or want to see other products?"
                ),
            )
        ]

        with patch(
            "app.services.chat_service.search_product_knowledge"
        ) as search:
            reply, sources_used = resolve_confirmation_response(
                db,
                "okay",
                history,
            )

        self.assertEqual(sources_used, 1)
        self.assertIn(product.content, reply)
        search.assert_not_called()


if __name__ == "__main__":
    unittest.main()
