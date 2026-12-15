
from datetime import datetime, timezone
from decimal import Decimal
import logging
import math
from typing import Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Path,
    Query,
    UploadFile,
    status,
)
from sqlalchemy import case, func, or_
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.core.dependencies import (
    get_approved_vendor,
    get_current_admin,
    get_product_manager,
)
from app.core.product_image_cleanup import (
    MAX_CLEANUP_ATTEMPTS,
    MAX_MANUAL_REQUEUES,
    enqueue_product_image_cleanup,
    process_pending_product_image_cleanups,
)
from app.core.product_image_operations import (
    ProductImagePersistenceError,
    cleanup_uploaded_image_or_enqueue,
    process_product_image_cleanup_job,
    persist_product_image_removal,
    persist_product_image_replacement,
    record_orphaned_upload,
)
from app.core.product_image_storage import (
    CloudinaryConfigurationError,
    InvalidProductImageError,
    MAX_PRODUCT_IMAGE_BYTES,
    ProductImageStorageError,
    upload_product_image,
    validate_product_image,
)
from app.core.product_eligibility import public_products_query
from app.core.product_embeddings import (
    ProductEmbeddingConfigurationError,
    semantic_product_search_enabled,
    sync_product_embedding_in_background,
)
from app.database import get_db
from app.services.knowledge_sync import sync_product_knowledge
from app.models import (
    Product,
    ProductImageCleanup,
    ProductImageCleanupRequeueAudit,
    ProductKnowledge,
    User,
)
from app.schemas import (
    ProductCreate,
    ProductCatalogResponse,
    ProductCategoryResponse,
    ProductImageCleanupJobResponse,
    ProductImageCleanupRetryResponse,
    ProductImageOperationResponse,
    ProductResponse,
    ProductUpdate,
)


router = APIRouter(
    prefix="/products",
    tags=["Products"]
)

logger = logging.getLogger(__name__)

CLEANUP_ERROR_CODES = {
    "CloudinaryConfigurationError",
    "ProductImageStorageError",
    "reference_check_failed",
    "referenced_by_product",
    "manually_requeued",
    "attempts_exhausted_after_lease",
}

MAX_CATALOG_PRICE = Decimal("99999999.99")


def _escaped_like_pattern(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _cleanup_job_response(
    job: ProductImageCleanup,
    requeue_history: list[ProductImageCleanupRequeueAudit],
) -> dict:
    return {
        "id": job.id,
        "public_id": job.public_id,
        "status": job.status,
        "attempt_count": job.attempt_count,
        "manual_requeue_count": job.manual_requeue_count,
        "last_error_code": (
            job.last_error
            if job.last_error in CLEANUP_ERROR_CODES
            else "unknown_error"
            if job.last_error
            else None
        ),
        "next_attempt_at": job.next_attempt_at,
        "lease_expires_at": job.lease_expires_at,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
        "completed_at": job.completed_at,
        "requeue_history": [
            {
                "admin_user_id": audit.admin_user_id,
                "previous_attempt_count": audit.previous_attempt_count,
                "previous_error_code": audit.previous_error_code,
                "requeued_at": audit.requeued_at,
            }
            for audit in requeue_history
        ],
    }


def _get_cleanup_requeue_history(
    db: Session,
    cleanup_job_id: int,
) -> list[ProductImageCleanupRequeueAudit]:
    return (
        db.query(ProductImageCleanupRequeueAudit)
        .filter(
            ProductImageCleanupRequeueAudit.cleanup_job_id == cleanup_job_id
        )
        .order_by(ProductImageCleanupRequeueAudit.requeued_at)
        .all()
    )


def _schedule_product_embedding_sync(
    background_tasks: BackgroundTasks,
    product_id: int,
) -> None:
    try:
        enabled = semantic_product_search_enabled()
    except ProductEmbeddingConfigurationError as error:
        logger.error(
            "Product embedding sync was not scheduled error_type=%s",
            type(error).__name__,
        )
        return
    if enabled:
        background_tasks.add_task(
            sync_product_embedding_in_background,
            product_id,
        )


# 1. Create a product
@router.post(
    "",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
)
@router.post(
    "/",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_product(
    product: ProductCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_product_manager)
):
    db_product = Product(
        name=product.name,
        description=product.description,
        price=product.price,
        stock=product.stock,
        category=product.category,
        vendor_id=(
            current_user.id
            if current_user.role == "vendor"
            else None
        )
    )

    db.add(db_product)
    db.commit()
    background_tasks.add_task(sync_product_knowledge, db_product.id)
    _schedule_product_embedding_sync(background_tasks, db_product.id)
    db.refresh(db_product)

    return db_product


# 2. Get products belonging to the current vendor
# Admin can view all products through this endpoint
@router.get(
    "/my",
    response_model=list[ProductResponse]
)
def get_my_products(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_product_manager)
):
    if current_user.role == "admin":
        return db.query(Product).all()

    return db.query(Product).filter(
        Product.vendor_id == current_user.id
    ).all()


def _assert_active_approved_vendor(
    db: Session,
    current_vendor: User,
    *,
    for_update: bool,
) -> None:
    query = (
        db.query(User)
        .filter(User.id == current_vendor.id)
        .populate_existing()
    )
    if for_update:
        query = query.with_for_update()
    vendor = query.first()

    if (
        vendor is None
        or vendor.role != "vendor"
        or not vendor.is_active
        or vendor.vendor_status != "approved"
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="An active, approved vendor account is required",
        )


def _get_owned_vendor_product(
    db: Session,
    product_id: int,
    current_vendor: User,
    *,
    for_update: bool = True,
) -> Product:
    _assert_active_approved_vendor(
        db,
        current_vendor,
        for_update=for_update,
    )
    query = db.query(Product).filter(Product.id == product_id)
    if for_update:
        query = query.with_for_update()
    product = query.populate_existing().first()

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found",
        )

    if product.vendor_id != current_vendor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only manage images for your own products",
        )

    return product


@router.post(
    "/image-cleanups/retry",
    response_model=ProductImageCleanupRetryResponse,
)
def retry_product_image_cleanups(
    db: Session = Depends(get_db),
    current_admin: User = Depends(get_current_admin),
):
    result = process_pending_product_image_cleanups(db)
    return {
        "claimed": result.claimed,
        "deleted": result.deleted,
        "retrying": result.retrying,
        "failed": result.failed,
        "deferred_referenced": result.deferred_referenced,
    }


@router.get(
    "/image-cleanups",
    response_model=list[ProductImageCleanupJobResponse],
)
def list_product_image_cleanup_jobs(
    status_filter: Literal[
        "pending",
        "processing",
        "completed",
        "failed",
    ] | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_admin: User = Depends(get_current_admin),
):
    query = db.query(ProductImageCleanup)
    if status_filter is not None:
        query = query.filter(ProductImageCleanup.status == status_filter)
    jobs = (
        query.order_by(
            ProductImageCleanup.created_at.desc(),
            ProductImageCleanup.id.desc(),
        )
        .offset(offset)
        .limit(limit)
        .all()
    )
    job_ids = [job.id for job in jobs]
    audits = (
        db.query(ProductImageCleanupRequeueAudit)
        .filter(
            ProductImageCleanupRequeueAudit.cleanup_job_id.in_(job_ids)
        )
        .order_by(ProductImageCleanupRequeueAudit.requeued_at)
        .all()
        if job_ids
        else []
    )
    histories: dict[int, list[ProductImageCleanupRequeueAudit]] = {}
    for audit in audits:
        histories.setdefault(audit.cleanup_job_id, []).append(audit)
    return [
        _cleanup_job_response(job, histories.get(job.id, []))
        for job in jobs
    ]


@router.get(
    "/image-cleanups/{cleanup_job_id}",
    response_model=ProductImageCleanupJobResponse,
)
def get_product_image_cleanup_job(
    cleanup_job_id: int = Path(ge=1),
    db: Session = Depends(get_db),
    current_admin: User = Depends(get_current_admin),
):
    job = db.get(ProductImageCleanup, cleanup_job_id)
    if job is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cleanup job not found",
        )
    return _cleanup_job_response(
        job,
        _get_cleanup_requeue_history(db, cleanup_job_id),
    )


@router.post(
    "/image-cleanups/{cleanup_job_id}/requeue",
    response_model=ProductImageCleanupJobResponse,
)
def requeue_failed_product_image_cleanup(
    cleanup_job_id: int = Path(ge=1),
    db: Session = Depends(get_db),
    current_admin: User = Depends(get_current_admin),
):
    job = (
        db.query(ProductImageCleanup)
        .filter(ProductImageCleanup.id == cleanup_job_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if job is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cleanup job not found",
        )
    if (
        job.status != "failed"
        or job.attempt_count < MAX_CLEANUP_ATTEMPTS
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only exhausted failed cleanup jobs can be requeued",
        )
    if job.manual_requeue_count >= MAX_MANUAL_REQUEUES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The cleanup job has reached its manual requeue limit",
        )

    now = datetime.now(timezone.utc)
    audit = ProductImageCleanupRequeueAudit(
        cleanup_job_id=job.id,
        admin_user_id=current_admin.id,
        previous_attempt_count=job.attempt_count,
        previous_error_code=(
            job.last_error
            if job.last_error in CLEANUP_ERROR_CODES
            else "unknown_error"
            if job.last_error
            else None
        ),
        requeued_at=now,
    )
    job.status = "pending"
    job.attempt_count = 0
    job.manual_requeue_count += 1
    job.last_error = "manually_requeued"
    job.next_attempt_at = now
    job.lease_token = None
    job.lease_expires_at = None
    job.completed_at = None
    job.updated_at = now
    db.add(audit)

    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Cleanup job could not be requeued. Try again later.",
        ) from error

    db.refresh(job)
    return _cleanup_job_response(
        job,
        _get_cleanup_requeue_history(db, job.id),
    )


@router.post(
    "/{product_id}/image",
    response_model=ProductImageOperationResponse,
)
def upload_product_image_for_vendor(
    product_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_vendor: User = Depends(get_approved_vendor),
):
    _get_owned_vendor_product(
        db,
        product_id,
        current_vendor,
        for_update=False,
    )
    db.rollback()
    image_data = file.file.read(MAX_PRODUCT_IMAGE_BYTES + 1)

    try:
        validate_product_image(image_data)
        stored_image = upload_product_image(image_data)
    except InvalidProductImageError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(error),
        ) from error
    except CloudinaryConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error
    except ProductImageStorageError as error:
        if error.orphaned_public_id:
            cleanup_recorded = record_orphaned_upload(
                db,
                error.orphaned_public_id,
                error,
            )
            detail = (
                "Cloudinary upload failed; cleanup is queued for retry."
                if cleanup_recorded
                else (
                    "Cloudinary upload failed and cleanup could not be "
                    "recorded. Contact support."
                )
            )
        else:
            detail = str(error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=detail,
        ) from error

    try:
        product = _get_owned_vendor_product(db, product_id, current_vendor)
    except HTTPException:
        db.rollback()
        cleanup_uploaded_image_or_enqueue(db, stored_image.public_id)
        raise

    try:
        operation = persist_product_image_replacement(
            db,
            product,
            stored_image,
        )
    except ProductImagePersistenceError as error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(error),
        ) from error

    return {
        "product": operation.product,
        "cleanup_warning": operation.cleanup_warning,
    }


@router.delete(
    "/{product_id}/image",
    response_model=ProductImageOperationResponse,
)
def remove_product_image_for_vendor(
    product_id: int,
    db: Session = Depends(get_db),
    current_vendor: User = Depends(get_approved_vendor),
):
    product = _get_owned_vendor_product(db, product_id, current_vendor)
    try:
        operation = persist_product_image_removal(db, product)
    except ProductImagePersistenceError as error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(error),
        ) from error

    return {
        "product": operation.product,
        "cleanup_warning": operation.cleanup_warning,
    }


@router.get("", response_model=list[ProductResponse])
def get_products(
    db: Session = Depends(get_db)
):
    return public_products_query(db).all()


@router.get("/categories", response_model=list[ProductCategoryResponse])
def get_product_categories(
    db: Session = Depends(get_db),
):
    rows = (
        public_products_query(db)
        .with_entities(Product.category, func.count(Product.id))
        .group_by(Product.category)
        .order_by(func.lower(Product.category), Product.category)
        .all()
    )
    return [{"name": name, "count": count} for name, count in rows]


@router.get("/catalog", response_model=ProductCatalogResponse)
def get_product_catalog(
    q: str | None = Query(default=None, max_length=150),
    category: str | None = Query(default=None, max_length=100),
    min_price: Decimal | None = Query(
        default=None,
        ge=0,
        le=MAX_CATALOG_PRICE,
    ),
    max_price: Decimal | None = Query(
        default=None,
        ge=0,
        le=MAX_CATALOG_PRICE,
    ),
    in_stock: bool | None = None,
    sort: Literal[
        "catalog",
        "relevance",
        "price_asc",
        "price_desc",
        "name_asc",
    ] = "relevance",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=24, ge=1, le=100),
    product_ids: list[int] | None = Query(
        default=None,
        alias="product_id",
        min_length=1,
        max_length=500,
    ),
    db: Session = Depends(get_db),
):
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Minimum price cannot exceed maximum price.",
        )

    query = public_products_query(db)
    search_term = q.strip().lower() if q else ""
    if search_term:
        pattern = _escaped_like_pattern(search_term)
        query = query.filter(
            or_(
                Product.name.ilike(pattern, escape="\\"),
                Product.category.ilike(pattern, escape="\\"),
                Product.description.ilike(pattern, escape="\\"),
            )
        )

    if category and category.strip():
        query = query.filter(
            func.lower(Product.category) == category.strip().lower()
        )
    if min_price is not None:
        query = query.filter(Product.price >= min_price)
    if max_price is not None:
        query = query.filter(Product.price <= max_price)
    if in_stock is True:
        query = query.filter(Product.stock > 0)
    elif in_stock is False:
        query = query.filter(Product.stock == 0)
    if product_ids is not None:
        query = query.filter(Product.id.in_(set(product_ids)))

    if sort == "price_asc":
        ordering = (Product.price.asc(), Product.id.asc())
    elif sort == "price_desc":
        ordering = (Product.price.desc(), Product.id.asc())
    elif sort == "name_asc":
        ordering = (func.lower(Product.name).asc(), Product.id.asc())
    elif sort == "relevance" and search_term:
        pattern = _escaped_like_pattern(search_term)
        starts_with_pattern = pattern.replace("%", "", 1)
        relevance = case(
            (func.lower(Product.name) == search_term, 0),
            (
                Product.name.ilike(starts_with_pattern, escape="\\"),
                1,
            ),
            (Product.category.ilike(pattern, escape="\\"), 2),
            else_=3,
        )
        ordering = (relevance, Product.id.asc())
    else:
        ordering = (Product.id.asc(),)

    total = query.order_by(None).count()
    total_pages = max(1, math.ceil(total / page_size))
    effective_page = min(page, total_pages)
    items = (
        query.order_by(*ordering)
        .offset((effective_page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        "items": items,
        "total": total,
        "page": effective_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


# 3. Get product by ID
@router.get("/{product_id}", response_model=ProductResponse)
def get_product(
    product_id: int,
    db: Session = Depends(get_db)
):
    product = (
        public_products_query(db)
        .filter(Product.id == product_id)
        .first()
    )

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found"
        )

    return product


# 4. Update product
@router.put("/{product_id}", response_model=ProductResponse)
def update_product(
    product_id: int,
    product_data: ProductUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_product_manager)
):
    try:
        product = (
            db.query(Product)
            .filter(Product.id == product_id)
            .with_for_update()
            .populate_existing()
            .first()
        )

        if product is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Product not found"
            )

        if current_user.role == "vendor":
            if product.vendor_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only update your own products"
                )

        update_data = product_data.model_dump(exclude_unset=True)
        embedding_content_changed = any(
            field in update_data
            for field in ("name", "description", "category")
        )

        for key, value in update_data.items():
            setattr(product, key, value)

        db.commit()
        background_tasks.add_task(sync_product_knowledge, product.id)
        if embedding_content_changed:
            _schedule_product_embedding_sync(
                background_tasks,
                product.id,
            )
        db.refresh(product)

        return product

    except Exception:
        db.rollback()
        raise


# 5. Delete product
@router.delete("/{product_id}")
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_product_manager),
    background_tasks: BackgroundTasks = None,
):
    product = (
        db.query(Product)
        .filter(Product.id == product_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found"
        )

    if current_user.role == "vendor":
        if product.vendor_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only delete your own products"
            )

    cleanup_job = None
    cleanup_warning = None
    try:
        if product.image_public_id:
            cleanup_job = enqueue_product_image_cleanup(
                db,
                product.image_public_id,
            )
        elif product.image_url:
            cleanup_warning = (
                "The product was deleted, but its image could not be queued "
                "for cleanup because its storage ID was unavailable."
            )
        db.query(ProductKnowledge).filter(
            ProductKnowledge.product_id == product.id,
            ProductKnowledge.doc_type == "product",
        ).delete(synchronize_session=False)
        db.delete(product)
        db.commit()
    except (SQLAlchemyError, ValueError):
        db.rollback()
        raise

    if background_tasks is not None:
        background_tasks.add_task(sync_product_knowledge, product_id)

    if cleanup_job is not None:
        cleanup_warning = process_product_image_cleanup_job(db, cleanup_job.id)

    return {
        "message": "Product deleted successfully",
        "cleanup_warning": cleanup_warning,
    }
