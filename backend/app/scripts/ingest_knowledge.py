from sqlalchemy import text

from app.core.rag_config import get_rag_settings
from app.database import SessionLocal
from app.models import Product, ProductKnowledge
from app.services.knowledge_sync import (
    REFRESH_LOCK_ID,
    KnowledgeDocument,
    embed_knowledge_documents,
    format_product,
)


POLICY_DOCUMENTS: tuple[KnowledgeDocument, ...] = (
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Shipping and Delivery",
        "content": (
            "All displayed product prices include applicable taxes. Standard "
            "delivery is ₹49 when the merchandise subtotal before coupons is "
            "below ₹499 and free when that pre-coupon subtotal is ₹499 or "
            "above, across supported Indian delivery locations. Coupons apply "
            "to merchandise only. Estimated delivery times depend on the "
            "destination address and product availability; an estimate is "
            "confirmed after order placement and is not guaranteed upfront. "
            "Check My Orders for updates or email support@sarvify.in."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Returns and Refunds",
        "content": (
            "A return request can be submitted within seven calendar days of "
            "delivery for an eligible paid and delivered order. Requests are "
            "subject to eligibility checks and review. Approved full-order "
            "refunds go to the original payment method through Razorpay and "
            "are expected within 5 to 7 business days after approval, subject "
            "to bank and payment-provider processing times. Check order or "
            "return status for updates."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Payments via Razorpay and UPI",
        "content": (
            "Online payments are handled through Razorpay checkout. UPI is "
            "available when offered by Razorpay for the transaction; other "
            "payment options depend on what checkout presents. An order is "
            "marked paid only after payment verification succeeds. Never "
            "share your UPI PIN or one-time password."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Customer Support",
        "content": (
            "For product, order, delivery, payment, return, or refund "
            "questions, email support@sarvify.in and include your order ID "
            "when applicable. The expected first response is within 24 to 48 "
            "hours, Monday through Saturday (IST). Never share your password, "
            "card security code, UPI PIN, or one-time password."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Terms of Service",
        "content": (
            "Sarvify brings customers and independent sellers together. "
            "Customer cancellation is available only for pending unpaid "
            "orders before a Razorpay checkout order is created; paid orders "
            "and orders with an existing Razorpay checkout order cannot be "
            "cancelled through the current order flow. Eligible paid and "
            "delivered orders may be submitted for return within seven "
            "calendar days of delivery, subject to review. These terms are "
            "governed by the laws of India, with exclusive jurisdiction in "
            "the competent courts located in Thane, Maharashtra, India."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Privacy Policy",
        "content": (
            "Sarvify uses account details, order and delivery information, "
            "return requests, and payment references to manage accounts, "
            "fulfil orders, verify payments, provide support, and meet "
            "applicable legal and accounting obligations. Signed-in customer "
            "chat messages and assistant replies are saved in account chat "
            "history. Razorpay processes payment transactions. Account and "
            "profile data, including saved chat history, are retained while "
            "the account is active; order, return, and transaction records "
            "are retained as needed for fulfilment and legal, tax, audit, "
            "dispute, and fraud-prevention obligations. Request account "
            "closure or personal-data deletion at support@sarvify.in; "
            "requests are subject to mandatory retention requirements."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Customer Website Navigation",
        "content": (
            "1. Use Home, Products, Wishlist, Shopping cart, and About; the "
            "header search box finds products, and signed-out visitors can "
            "choose Login or Register. 2. After signing in as a customer, "
            "use Returns, Notifications, My Orders, My account, or Log out; "
            "Saved items lets customers manage multiple wishlists."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Product Browsing and Product Details",
        "content": (
            "1. Open Products or search from the header, filter by category, "
            "price, or availability, sort results, and open a product to see "
            "its details and stock. 2. Choose a quantity and select Add to "
            "cart or Buy now; Buy now proceeds to checkout."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Wishlist Navigation and Saving",
        "content": (
            "1. Open Wishlist or Saved items in the customer header to view "
            "saved products. 2. Use the heart button on a product card or "
            "details page to save it; guest saves stay on this device while "
            "signed-in customer saves sync to the account, where customers "
            "can manage multiple wishlists."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Shopping Cart and Checkout",
        "content": (
            "1. Sign in with an active customer account, open Shopping cart, "
            "adjust quantity with plus or minus, Remove an item or Clear "
            "cart, then choose Checkout. 2. Enter the shipping address for "
            "this order, optionally Apply a coupon, and select Place order; "
            "Sarvify opens the new order's details."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Customer Account and Shipping Address",
        "content": (
            "1. Open My account from the customer header to view your name, "
            "email, account type, and status; this page does not edit profile "
            "details or manage saved addresses. 2. Enter a shipping address "
            "for each order at Checkout, and choose Log out in the header or "
            "mobile menu to end your session."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Order History, Tracking, and Cancellation",
        "content": (
            "1. Open My Orders, choose Active Orders or Cancelled Orders, "
            "then select View details to see order status and the tracking "
            "timeline. 2. If Cancel Order is shown, select it and confirm; "
            "paid orders and pending orders with a Razorpay checkout session "
            "cannot be cancelled."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Paying for an Order with Razorpay",
        "content": (
            "1. Open order details and select Pay Now when payment is pending "
            "and the order is not cancelled; Razorpay Secure Checkout shows "
            "the payment methods available for that transaction, including "
            "UPI only when offered. 2. Wait for Sarvify to verify payment; "
            "the order is confirmed as paid only after verification succeeds."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Return Requests and Customer Notifications",
        "content": (
            "1. Open Returns and choose Request return for an eligible paid "
            "and delivered order within seven calendar days; on order details "
            "choose a reason, enter 10 to 2000 characters of details, and "
            "submit Request a return. 2. Check request status under Returns "
            "or order details, and check Notifications for order, return, "
            "and refund updates; approved full-order refunds go to the "
            "original payment method and are expected within 5 to 7 business "
            "days after approval, subject to bank/payment-provider timing."
        ),
        "in_stock": True,
    },
)


def main() -> None:
    with SessionLocal() as db:
        products = db.query(Product).order_by(Product.id).all()
        documents = [format_product(product) for product in products]

    documents.extend(POLICY_DOCUMENTS)
    vectors = embed_knowledge_documents(documents)

    records = [
        ProductKnowledge(**document, embedding=vector)
        for document, vector in zip(documents, vectors)
    ]
    with SessionLocal() as db:
        with db.begin():
            db.execute(
                text(
                    "SELECT pg_advisory_xact_lock(CAST(:lock_id AS BIGINT))"
                ),
                {"lock_id": REFRESH_LOCK_ID},
            )
            db.query(ProductKnowledge).delete(synchronize_session=False)
            db.add_all(records)

    settings = get_rag_settings()
    print(
        f"Refreshed {len(records)} {settings.knowledge_index_name} rows "
        f"using {settings.embedding_model} "
        f"({len(documents) - len(POLICY_DOCUMENTS)} products, "
        f"{len(POLICY_DOCUMENTS)} policies)."
    )


if __name__ == "__main__":
    main()
