from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_customer
from app.core import review_service
from app.database import get_db
from app.models import User
from app.schemas import (
    ProductReviewCreate,
    ProductReviewListResponse,
    ProductReviewResponse,
    ProductReviewUpdate,
)

router = APIRouter(tags=["Product Reviews"])
public_router = APIRouter(prefix="/products", tags=["Product Reviews"])


@public_router.get(
    "/{product_id}/reviews",
    response_model=ProductReviewListResponse,
)
def list_product_reviews(
    product_id: int = Path(gt=0),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return review_service.list_public_reviews(
        db,
        product_id,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/reviews/my",
    response_model=ProductReviewResponse | None,
)
def get_my_review(
    product_id: int = Query(gt=0),
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    return review_service.get_customer_review(
        db,
        customer.id,
        product_id,
    )


@router.post(
    "/reviews",
    response_model=ProductReviewResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_review(
    payload: ProductReviewCreate,
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    return review_service.create_customer_review(
        db,
        customer_id=customer.id,
        product_id=payload.product_id,
        rating=payload.rating,
        body=payload.body,
    )


@router.patch(
    "/reviews/{review_id}",
    response_model=ProductReviewResponse,
)
def update_review(
    payload: ProductReviewUpdate,
    review_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    return review_service.update_customer_review(
        db,
        customer_id=customer.id,
        review_id=review_id,
        rating=payload.rating,
        body=payload.body,
    )


@router.delete(
    "/reviews/{review_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_review(
    review_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    review_service.delete_customer_review(
        db,
        customer_id=customer.id,
        review_id=review_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
