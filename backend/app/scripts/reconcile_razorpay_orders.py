from app.core.payment_reconciliation import reconcile_stale_razorpay_orders
from app.database import SessionLocal
from app.services.knowledge_sync import sync_product_knowledge


def main() -> None:
    db = SessionLocal()
    try:
        summary = reconcile_stale_razorpay_orders(db)
    finally:
        db.close()

    for product_id in summary.released_product_ids:
        sync_product_knowledge(product_id)

    print(
        "Razorpay reconciliation complete: "
        f"examined={summary.examined}, "
        f"captured={summary.captured}, "
        f"expired={summary.expired}, "
        f"skipped={summary.skipped}, "
        f"provider_errors={summary.provider_errors}"
    )
    if summary.provider_errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
