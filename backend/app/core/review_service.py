from math import ceil

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.product_eligibility import public_products_query
from app.models import Order, OrderItem, Product, ProductReview

MAX_REVIEW_PAGE_SIZE = 100


def _public_product(db: Session, product_id: int) -> Product:
    product = (
        public_products_query(db)
        .filter(Product.id == product_id)
        .first()
    )
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found or unavailable.",
        )
    return product


def list_public_reviews(
    db: Session,
    product_id: int,
    *,
    page: int,
    page_size: int,
) -> dict:
    if page < 1 or page_size < 1 or page_size > MAX_REVIEW_PAGE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Review page and page size are outside the allowed range.",
        )
    _public_product(db, product_id)
    query = db.query(ProductReview).filter(
        ProductReview.product_id == product_id
    )
    total = query.count()
    average_rating = (
        db.query(func.avg(ProductReview.rating))
        .filter(ProductReview.product_id == product_id)
        .scalar()
    )
    total_pages = max(1, ceil(total / page_size))
    current_page = min(page, total_pages)
    rows = (
        query.order_by(ProductReview.created_at.desc(), ProductReview.id.desc())
        .offset((current_page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        "items": [
            {
                "id": row.id,
                "product_id": row.product_id,
                "rating": row.rating,
                "body": row.body,
                "verified_purchase": True,
                "created_at": row.created_at,
                "updated_at": row.updated_at,
            }
            for row in rows
        ],
        "average_rating": average_rating,
        "total": total,
        "page": current_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


def get_customer_review(
    db: Session,
    customer_id: int,
    product_id: int,
) -> dict | None:
    review = (
        db.query(ProductReview)
        .filter(
            ProductReview.user_id == customer_id,
            ProductReview.product_id == product_id,
        )
        .first()
    )
    if review is None:
        return None
    return {
        "id": review.id,
        "product_id": review.product_id,
        "rating": review.rating,
        "body": review.body,
        "verified_purchase": True,
        "created_at": review.created_at,
        "updated_at": review.updated_at,
    }


def create_customer_review(
    db: Session,
    *,
    customer_id: int,
    product_id: int,
    rating: int,
    body: str,
) -> dict:
    body = body.strip()
    if not body or len(body) > 2000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Review text must contain between 1 and 2000 characters.",
        )
    _public_product(db, product_id)
    purchase = (
        db.query(OrderItem.id)
        .join(Order, Order.id == OrderItem.order_id)
        .filter(
            Order.user_id == customer_id,
            Order.payment_status == "paid",
            Order.status == "delivered",
            OrderItem.product_id == product_id,
        )
        .order_by(Order.created_at.desc(), OrderItem.id.desc())
        .first()
    )
    if purchase is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A delivered purchase is required to review this product.",
        )

    review = ProductReview(
        product_id=product_id,
        user_id=customer_id,
        order_item_id=purchase.id,
        rating=rating,
        body=body,
    )
    db.add(review)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already reviewed this product.",
        ) from error
    db.refresh(review)
    return get_customer_review(db, customer_id, product_id)


def update_customer_review(
    db: Session,
    *,
    customer_id: int,
    review_id: int,
    rating: int | None,
    body: str | None,
) -> dict:
    review = (
        db.query(ProductReview)
        .filter(
            ProductReview.id == review_id,
            ProductReview.user_id == customer_id,
        )
        .with_for_update()
        .first()
    )
    if review is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found.",
        )
    if rating is not None:
        review.rating = rating
    if body is not None:
        review.body = body
    db.commit()
    return get_customer_review(db, customer_id, review.product_id)


def delete_customer_review(
    db: Session,
    *,
    customer_id: int,
    review_id: int,
) -> None:
    review = (
        db.query(ProductReview)
        .filter(
            ProductReview.id == review_id,
            ProductReview.user_id == customer_id,
        )
        .with_for_update()
        .first()
    )
    if review is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found.",
        )
    db.delete(review)
    db.commit()
