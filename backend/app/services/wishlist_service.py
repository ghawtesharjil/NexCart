from math import ceil

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.product_eligibility import (
    is_approved_vendor,
    lock_product_vendors,
    public_products_query,
)
from app.models import Product, User, Wishlist, WishlistItem

DEFAULT_WISHLIST_NAME = "My Wishlist"
MAX_WISHLISTS_PER_CUSTOMER = 20
MAX_ITEMS_PER_WISHLIST = 500
MAX_WISHLIST_PAGE_SIZE = 100


def _lock_customer(db: Session, current_user: User) -> User:
    customer = (
        db.query(User)
        .filter(
            User.id == current_user.id,
            User.role == "customer",
            User.is_active.is_(True),
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="An active customer account is required to use wishlists.",
        )
    return customer


def _get_or_create_default(
    db: Session,
    customer: User,
) -> Wishlist:
    wishlist = (
        db.query(Wishlist)
        .filter(
            Wishlist.user_id == customer.id,
            Wishlist.is_default.is_(True),
        )
        .with_for_update()
        .first()
    )
    if wishlist is not None:
        return wishlist

    wishlist = Wishlist(
        user_id=customer.id,
        name=DEFAULT_WISHLIST_NAME,
        is_default=True,
    )
    try:
        with db.begin_nested():
            db.add(wishlist)
            db.flush()
    except IntegrityError:
        wishlist = (
            db.query(Wishlist)
            .filter(
                Wishlist.user_id == customer.id,
                Wishlist.is_default.is_(True),
            )
            .with_for_update()
            .first()
        )
        if wishlist is None:
            raise
    return wishlist


def _get_owned_wishlist(
    db: Session,
    customer_id: int,
    wishlist_id: int,
    *,
    lock: bool = False,
) -> Wishlist:
    query = db.query(Wishlist).filter(
        Wishlist.id == wishlist_id,
        Wishlist.user_id == customer_id,
    )
    if lock:
        query = query.with_for_update().populate_existing()
    wishlist = query.first()
    if wishlist is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Wishlist not found.",
        )
    return wishlist


def _format_summary(db: Session, wishlist: Wishlist) -> dict:
    product_ids = [
        row.product_id
        for row in (
            db.query(WishlistItem.product_id)
            .filter(WishlistItem.wishlist_id == wishlist.id)
            .order_by(WishlistItem.created_at.desc(), WishlistItem.id.desc())
            .all()
        )
    ]
    return {
        "id": wishlist.id,
        "name": wishlist.name,
        "is_default": wishlist.is_default,
        "item_count": len(product_ids),
        "product_ids": product_ids,
        "created_at": wishlist.created_at,
        "updated_at": wishlist.updated_at,
    }


def _format_detail(
    db: Session,
    wishlist: Wishlist,
    *,
    page: int,
    page_size: int,
) -> dict:
    summary = _format_summary(db, wishlist)
    total = summary["item_count"]
    total_pages = max(1, ceil(total / page_size))
    current_page = min(max(page, 1), total_pages)
    items = (
        db.query(WishlistItem)
        .filter(WishlistItem.wishlist_id == wishlist.id)
        .order_by(WishlistItem.created_at.desc(), WishlistItem.id.desc())
        .offset((current_page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    item_product_ids = [item.product_id for item in items]
    products = (
        public_products_query(db)
        .filter(Product.id.in_(item_product_ids))
        .all()
        if item_product_ids
        else []
    )
    products_by_id = {product.id: product for product in products}

    return {
        **summary,
        "items": [
            {
                "product_id": item.product_id,
                "created_at": item.created_at,
                "product": products_by_id.get(item.product_id),
                "is_available": item.product_id in products_by_id,
            }
            for item in items
        ],
        "total": total,
        "page": current_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


def list_customer_wishlists(db: Session, current_user: User) -> list[dict]:
    customer = _lock_customer(db, current_user)
    _get_or_create_default(db, customer)
    db.commit()
    wishlists = (
        db.query(Wishlist)
        .filter(Wishlist.user_id == customer.id)
        .order_by(Wishlist.is_default.desc(), Wishlist.updated_at.desc(), Wishlist.id)
        .all()
    )
    return [_format_summary(db, wishlist) for wishlist in wishlists]


def get_customer_wishlist(
    db: Session,
    current_user: User,
    wishlist_id: int,
    *,
    page: int = 1,
    page_size: int = 24,
) -> dict:
    if page < 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Page must be a positive integer.",
        )
    if page_size < 1 or page_size > MAX_WISHLIST_PAGE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Page size must be between 1 and {MAX_WISHLIST_PAGE_SIZE}.",
        )

    customer = _lock_customer(db, current_user)
    wishlist = _get_owned_wishlist(db, customer.id, wishlist_id)
    return _format_detail(
        db,
        wishlist,
        page=page,
        page_size=page_size,
    )


def create_customer_wishlist(
    db: Session,
    current_user: User,
    name: str,
) -> dict:
    normalized_name = name.strip()
    if not normalized_name or len(normalized_name) > 80:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Wishlist name must contain between 1 and 80 characters.",
        )

    customer = _lock_customer(db, current_user)
    count = (
        db.query(Wishlist)
        .filter(Wishlist.user_id == customer.id)
        .count()
    )
    if count >= MAX_WISHLISTS_PER_CUSTOMER:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"You can have up to {MAX_WISHLISTS_PER_CUSTOMER} wishlists.",
        )

    if (
        db.query(Wishlist.id)
        .filter(
            Wishlist.user_id == customer.id,
            func.lower(Wishlist.name) == normalized_name.lower(),
        )
        .first()
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A wishlist with this name already exists.",
        )

    wishlist = Wishlist(
        user_id=customer.id,
        name=normalized_name,
        is_default=False,
    )
    db.add(wishlist)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A wishlist with this name already exists.",
        ) from error
    db.refresh(wishlist)
    return _format_summary(db, wishlist)


def rename_customer_wishlist(
    db: Session,
    current_user: User,
    wishlist_id: int,
    name: str,
) -> dict:
    normalized_name = name.strip()
    if not normalized_name or len(normalized_name) > 80:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Wishlist name must contain between 1 and 80 characters.",
        )

    customer = _lock_customer(db, current_user)
    wishlist = _get_owned_wishlist(
        db,
        customer.id,
        wishlist_id,
        lock=True,
    )
    duplicate = (
        db.query(Wishlist.id)
        .filter(
            Wishlist.user_id == customer.id,
            Wishlist.id != wishlist.id,
            func.lower(Wishlist.name) == normalized_name.lower(),
        )
        .first()
    )
    if duplicate:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A wishlist with this name already exists.",
        )

    wishlist.name = normalized_name
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A wishlist with this name already exists.",
        ) from error
    db.refresh(wishlist)
    return _format_summary(db, wishlist)


def delete_customer_wishlist(
    db: Session,
    current_user: User,
    wishlist_id: int,
) -> None:
    customer = _lock_customer(db, current_user)
    wishlist = _get_owned_wishlist(
        db,
        customer.id,
        wishlist_id,
        lock=True,
    )
    if wishlist.is_default:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The default wishlist cannot be deleted.",
        )
    db.delete(wishlist)
    db.commit()


def _get_public_product(db: Session, product_id: int) -> Product:
    product = (
        public_products_query(db)
        .filter(Product.id == product_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found or unavailable.",
        )

    vendors = lock_product_vendors(db, [product])
    if not is_approved_vendor(vendors.get(product.vendor_id)):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found or unavailable.",
        )
    return product


def add_customer_wishlist_item(
    db: Session,
    current_user: User,
    wishlist_id: int,
    product_id: int,
) -> dict:
    customer = _lock_customer(db, current_user)
    wishlist = _get_owned_wishlist(
        db,
        customer.id,
        wishlist_id,
        lock=True,
    )
    _get_public_product(db, product_id)
    existing = (
        db.query(WishlistItem)
        .filter(
            WishlistItem.wishlist_id == wishlist.id,
            WishlistItem.product_id == product_id,
        )
        .with_for_update()
        .first()
    )
    if existing is not None:
        return _format_detail(db, wishlist, page=1, page_size=24)

    item_count = (
        db.query(WishlistItem.id)
        .filter(WishlistItem.wishlist_id == wishlist.id)
        .count()
    )
    if item_count >= MAX_ITEMS_PER_WISHLIST:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A wishlist can contain up to {MAX_ITEMS_PER_WISHLIST} products.",
        )

    db.add(WishlistItem(wishlist_id=wishlist.id, product_id=product_id))
    wishlist.updated_at = func.now()
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        wishlist = _get_owned_wishlist(db, customer.id, wishlist_id)
        existing = (
            db.query(WishlistItem.id)
            .filter(
                WishlistItem.wishlist_id == wishlist.id,
                WishlistItem.product_id == product_id,
            )
            .first()
        )
        if existing is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The wishlist changed. Refresh and try again.",
            ) from error
    wishlist = _get_owned_wishlist(db, customer.id, wishlist_id)
    return _format_detail(db, wishlist, page=1, page_size=24)


def remove_customer_wishlist_item(
    db: Session,
    current_user: User,
    wishlist_id: int,
    product_id: int,
) -> None:
    customer = _lock_customer(db, current_user)
    wishlist = _get_owned_wishlist(
        db,
        customer.id,
        wishlist_id,
        lock=True,
    )
    item = (
        db.query(WishlistItem)
        .filter(
            WishlistItem.wishlist_id == wishlist.id,
            WishlistItem.product_id == product_id,
        )
        .with_for_update()
        .first()
    )
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Wishlist item not found.",
        )

    db.delete(item)
    wishlist.updated_at = func.now()
    db.commit()


def move_customer_wishlist_item(
    db: Session,
    current_user: User,
    source_wishlist_id: int,
    product_id: int,
    target_wishlist_id: int,
) -> dict:
    if source_wishlist_id == target_wishlist_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Choose a different wishlist.",
        )

    customer = _lock_customer(db, current_user)
    source = _get_owned_wishlist(
        db,
        customer.id,
        source_wishlist_id,
        lock=True,
    )
    target = _get_owned_wishlist(
        db,
        customer.id,
        target_wishlist_id,
        lock=True,
    )
    item = (
        db.query(WishlistItem)
        .filter(
            WishlistItem.wishlist_id == source.id,
            WishlistItem.product_id == product_id,
        )
        .with_for_update()
        .first()
    )
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Wishlist item not found.",
        )

    target_item = (
        db.query(WishlistItem.id)
        .filter(
            WishlistItem.wishlist_id == target.id,
            WishlistItem.product_id == product_id,
        )
        .first()
    )
    if target_item is not None:
        db.delete(item)
    else:
        target_count = (
            db.query(WishlistItem.id)
            .filter(WishlistItem.wishlist_id == target.id)
            .count()
        )
        if target_count >= MAX_ITEMS_PER_WISHLIST:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A wishlist can contain up to {MAX_ITEMS_PER_WISHLIST} products.",
            )
        item.wishlist_id = target.id

    source.updated_at = func.now()
    target.updated_at = func.now()
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The wishlist changed. Refresh and try again.",
        ) from error

    target = _get_owned_wishlist(db, customer.id, target.id)
    return _format_detail(db, target, page=1, page_size=24)


def merge_customer_guest_wishlist(
    db: Session,
    current_user: User,
    product_ids: list[int],
) -> dict:
    if (
        not product_ids
        or len(product_ids) > MAX_ITEMS_PER_WISHLIST
        or any(
            not isinstance(product_id, int)
            or isinstance(product_id, bool)
            or product_id <= 0
            for product_id in product_ids
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Provide between 1 and 500 positive product IDs.",
        )

    customer = _lock_customer(db, current_user)
    wishlist = _get_or_create_default(db, customer)
    unique_ids = list(dict.fromkeys(product_ids))
    public_products = (
        public_products_query(db)
        .filter(Product.id.in_(unique_ids))
        .with_for_update()
        .populate_existing()
        .all()
    )
    vendors = lock_product_vendors(db, public_products)
    eligible_ids = {
        product.id
        for product in public_products
        if is_approved_vendor(vendors.get(product.vendor_id))
    }
    accepted_product_ids = [
        product_id for product_id in unique_ids if product_id in eligible_ids
    ]
    unavailable_product_ids = [
        product_id for product_id in unique_ids if product_id not in eligible_ids
    ]

    existing_ids = {
        row.product_id
        for row in (
            db.query(WishlistItem.product_id)
            .filter(
                WishlistItem.wishlist_id == wishlist.id,
                WishlistItem.product_id.in_(accepted_product_ids),
            )
            .with_for_update()
            .all()
        )
    } if accepted_product_ids else set()
    new_product_ids = [
        product_id
        for product_id in accepted_product_ids
        if product_id not in existing_ids
    ]
    current_count = (
        db.query(WishlistItem.id)
        .filter(WishlistItem.wishlist_id == wishlist.id)
        .count()
    )
    if current_count + len(new_product_ids) > MAX_ITEMS_PER_WISHLIST:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "The default wishlist is full. Remove saved products and retry "
                "the guest wishlist sync."
            ),
        )

    for product_id in new_product_ids:
        db.add(WishlistItem(wishlist_id=wishlist.id, product_id=product_id))
    if new_product_ids:
        wishlist.updated_at = func.now()

    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The wishlist changed. Retry the guest wishlist sync.",
        ) from error

    wishlist = _get_owned_wishlist(db, customer.id, wishlist.id)
    return {
        "wishlist": _format_detail(db, wishlist, page=1, page_size=24),
        "accepted_product_ids": accepted_product_ids,
        "unavailable_product_ids": unavailable_product_ids,
    }
