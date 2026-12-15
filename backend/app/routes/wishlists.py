from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_customer
from app.database import get_db
from app.models import User
from app.schemas import (
    WishlistCreateRequest,
    WishlistDetailResponse,
    WishlistItemAddRequest,
    WishlistItemMoveRequest,
    WishlistMergeRequest,
    WishlistMergeResponse,
    WishlistRenameRequest,
    WishlistSummaryResponse,
)
from app.services import wishlist_service

router = APIRouter(
    prefix="/wishlists",
    tags=["Customer Wishlists"],
)


@router.post(
    "/merge",
    response_model=WishlistMergeResponse,
)
def merge_guest_wishlist(
    payload: WishlistMergeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.merge_customer_guest_wishlist(
        db,
        current_user,
        payload.product_ids,
    )


@router.get(
    "",
    response_model=list[WishlistSummaryResponse],
)
@router.get(
    "/",
    response_model=list[WishlistSummaryResponse],
    include_in_schema=False,
)
def list_wishlists(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.list_customer_wishlists(db, current_user)


@router.post(
    "",
    response_model=WishlistSummaryResponse,
    status_code=status.HTTP_201_CREATED,
)
@router.post(
    "/",
    response_model=WishlistSummaryResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_wishlist(
    payload: WishlistCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.create_customer_wishlist(
        db,
        current_user,
        payload.name,
    )


@router.get(
    "/{wishlist_id}",
    response_model=WishlistDetailResponse,
)
def get_wishlist(
    wishlist_id: int = Path(gt=0),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=24, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.get_customer_wishlist(
        db,
        current_user,
        wishlist_id,
        page=page,
        page_size=page_size,
    )


@router.patch(
    "/{wishlist_id}",
    response_model=WishlistSummaryResponse,
)
def rename_wishlist(
    payload: WishlistRenameRequest,
    wishlist_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.rename_customer_wishlist(
        db,
        current_user,
        wishlist_id,
        payload.name,
    )


@router.delete(
    "/{wishlist_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_wishlist(
    wishlist_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    wishlist_service.delete_customer_wishlist(db, current_user, wishlist_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{wishlist_id}/items",
    response_model=WishlistDetailResponse,
)
def add_wishlist_item(
    payload: WishlistItemAddRequest,
    wishlist_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.add_customer_wishlist_item(
        db,
        current_user,
        wishlist_id,
        payload.product_id,
    )


@router.delete(
    "/{wishlist_id}/items/{product_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_wishlist_item(
    wishlist_id: int = Path(gt=0),
    product_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    wishlist_service.remove_customer_wishlist_item(
        db,
        current_user,
        wishlist_id,
        product_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{wishlist_id}/items/{product_id}/move",
    response_model=WishlistDetailResponse,
)
def move_wishlist_item(
    payload: WishlistItemMoveRequest,
    wishlist_id: int = Path(gt=0),
    product_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    return wishlist_service.move_customer_wishlist_item(
        db,
        current_user,
        wishlist_id,
        product_id,
        payload.target_wishlist_id,
    )
