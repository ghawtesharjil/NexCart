from sqlalchemy import text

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
            "Delivery serviceability, charges, and estimated arrival depend "
            "on the delivery address and the options available at checkout. "
            "Check your order details for status updates, and contact store "
            "support if a shipment is delayed."
        ),
        "in_stock": True,
    },
    {
        "product_id": None,
        "doc_type": "policy",
        "title": "Returns and Refunds",
        "content": (
            "A return request can be submitted within 7 days of delivery for "
            "a paid, delivered order. Requests are subject to order "
            "eligibility and review. Approved refunds are handled through "
            "Razorpay; check the order or return status for updates."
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
            "questions, contact the store through its available support "
            "channel and include your order ID when applicable. Never share "
            "your password, card security code, UPI PIN, or one-time password."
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
            "NexCart opens the new order's details."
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
            "UPI only when offered. 2. Wait for NexCart to verify payment; "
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
            "and refund updates; approved refunds go to the original payment "
            "method."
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

    print(
        f"Refreshed {len(records)} product_knowledge rows "
        f"({len(documents) - len(POLICY_DOCUMENTS)} products, "
        f"{len(POLICY_DOCUMENTS)} policies)."
    )


if __name__ == "__main__":
    main()
