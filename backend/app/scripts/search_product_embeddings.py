import argparse
import json

from app.core.semantic_product_search import search_products_semantically
from app.database import SessionLocal
from app.schemas import SemanticProductSearchRequest


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run a semantic product search against the catalog."
    )
    parser.add_argument("--query", required=True)
    parser.add_argument("--category", default=None)
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--page-size", type=int, default=5)
    parser.add_argument("--min-price", type=float, default=None)
    parser.add_argument("--max-price", type=float, default=None)
    parser.add_argument(
        "--include-out-of-stock",
        action="store_true",
    )
    args = parser.parse_args()

    request = SemanticProductSearchRequest(
        query=args.query,
        category=args.category,
        min_price=args.min_price,
        max_price=args.max_price,
        in_stock=None if args.include_out_of_stock else True,
        page=args.page,
        page_size=args.page_size,
    )
    db = SessionLocal()
    try:
        results = search_products_semantically(db, request)
        print(json.dumps(results.model_dump(mode="json"), ensure_ascii=False))
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
