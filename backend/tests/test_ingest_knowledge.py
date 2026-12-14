from decimal import Decimal
from types import SimpleNamespace
import unittest

from app.scripts.ingest_knowledge import POLICY_DOCUMENTS
from app.services.knowledge_sync import format_product


class IngestKnowledgeTests(unittest.TestCase):
    def test_product_document_formats_catalog_fields_and_availability(self):
        product = SimpleNamespace(
            id=42,
            name="  Trail   Bottle ",
            category="Outdoor Gear",
            price=Decimal("1250"),
            description="  Double-wall\n steel bottle. ",
            stock=3,
        )

        document = format_product(product)

        self.assertEqual(document["product_id"], 42)
        self.assertEqual(document["doc_type"], "product")
        self.assertEqual(document["title"], "Trail Bottle")
        self.assertTrue(document["in_stock"])
        self.assertIn("Category: Outdoor Gear.", document["content"])
        self.assertIn("Price: ₹1,250.00.", document["content"])
        self.assertIn("Description: Double-wall steel bottle.", document["content"])
        self.assertIn("Availability: In stock (3 units).", document["content"])

    def test_product_without_stock_is_marked_unavailable(self):
        product = SimpleNamespace(
            id=7,
            name="Desk Lamp",
            category="Lighting",
            price=Decimal("499.00"),
            description=None,
            stock=0,
        )

        document = format_product(product)

        self.assertFalse(document["in_stock"])
        self.assertIn("Availability: Out of stock.", document["content"])
        self.assertNotIn("Description:", document["content"])

    def test_policy_documents_cover_store_topics_without_product_ids(self):
        self.assertEqual(len(POLICY_DOCUMENTS), 14)
        self.assertTrue(
            all(document["doc_type"] == "policy" for document in POLICY_DOCUMENTS)
        )
        self.assertTrue(
            all(document["product_id"] is None for document in POLICY_DOCUMENTS)
        )
        self.assertEqual(
            {document["title"] for document in POLICY_DOCUMENTS},
            {
                "Shipping and Delivery",
                "Returns and Refunds",
                "Payments via Razorpay and UPI",
                "Customer Support",
                "Terms of Service",
                "Privacy Policy",
                "Customer Website Navigation",
                "Product Browsing and Product Details",
                "Wishlist Navigation and Saving",
                "Shopping Cart and Checkout",
                "Customer Account and Shipping Address",
                "Order History, Tracking, and Cancellation",
                "Paying for an Order with Razorpay",
                "Return Requests and Customer Notifications",
            },
        )

    def test_customer_guides_match_available_routes_and_actions(self):
        documents_by_title = {
            document["title"]: document["content"]
            for document in POLICY_DOCUMENTS
        }

        self.assertIn("My Orders", documents_by_title["Customer Website Navigation"])
        self.assertIn("My account", documents_by_title["Customer Website Navigation"])
        self.assertIn("does not edit profile", documents_by_title["Customer Account and Shipping Address"])
        self.assertIn("Buy now", documents_by_title["Product Browsing and Product Details"])
        self.assertIn("Saved items", documents_by_title["Wishlist Navigation and Saving"])
        self.assertIn("Razorpay Secure Checkout", documents_by_title["Paying for an Order with Razorpay"])
        self.assertIn("seven calendar days", documents_by_title["Return Requests and Customer Notifications"])
        self.assertIn("₹49", documents_by_title["Shipping and Delivery"])
        self.assertIn("below ₹499", documents_by_title["Shipping and Delivery"])
        self.assertIn("support@sarvify.in", documents_by_title["Customer Support"])
        self.assertIn("Thane, Maharashtra", documents_by_title["Terms of Service"])
        self.assertIn("chat messages", documents_by_title["Privacy Policy"])
        self.assertIn(
            "5 to 7 business days after approval",
            documents_by_title["Returns and Refunds"],
        )


if __name__ == "__main__":
    unittest.main()
