import argparse
import logging

from sqlalchemy.exc import SQLAlchemyError

from app.core.product_embeddings import ProductEmbeddingError, index_products
from app.database import SessionLocal


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Index product catalog text with the configured local model."
    )
    parser.add_argument("--batch-size", type=int, default=100)
    parser.add_argument(
        "--force",
        action="store_true",
        help="Regenerate all embeddings for the configured model.",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO)
    db = SessionLocal()
    try:
        summary = index_products(
            db,
            batch_size=args.batch_size,
            force=args.force,
        )
    except (ProductEmbeddingError, SQLAlchemyError, ValueError) as error:
        db.rollback()
        logging.getLogger(__name__).error(
            "Product indexing failed error_type=%s",
            type(error).__name__,
        )
        return 1
    finally:
        db.close()

    print(
        f"Product indexing complete: indexed={summary.indexed}, "
        f"unchanged={summary.unchanged}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
