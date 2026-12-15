from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import uuid

from sqlalchemy import and_, or_
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.product_image_storage import (
    CloudinaryConfigurationError,
    ProductImageStorageError,
    PRODUCT_IMAGE_FOLDER,
    delete_product_image,
)
from app.models import Product, ProductImageCleanup


MAX_CLEANUP_ATTEMPTS = 8
MAX_CLEANUP_BATCH_SIZE = 25
INITIAL_RETRY_DELAY_SECONDS = 60
MAX_RETRY_DELAY_SECONDS = 24 * 60 * 60
REFERENCE_RECHECK_DELAY_SECONDS = 60 * 60
CLEANUP_LEASE_SECONDS = 15 * 60
MAX_MANUAL_REQUEUES = 3


@dataclass
class CleanupBatchResult:
    claimed: int = 0
    deleted: int = 0
    retrying: int = 0
    failed: int = 0
    deferred_referenced: int = 0


def retry_delay_seconds(attempt_count: int) -> int:
    return min(
        INITIAL_RETRY_DELAY_SECONDS * (2 ** max(0, attempt_count - 1)),
        MAX_RETRY_DELAY_SECONDS,
    )


def enqueue_product_image_cleanup(
    db: Session,
    public_id: str,
) -> ProductImageCleanup:
    if not public_id.startswith(f"{PRODUCT_IMAGE_FOLDER}/"):
        raise ValueError("Only Sarvify product image IDs can be queued.")

    values = {
        "public_id": public_id,
        "status": "pending",
        "attempt_count": 0,
        "manual_requeue_count": 0,
        "next_attempt_at": datetime.now(timezone.utc),
    }
    dialect_name = db.get_bind().dialect.name
    if dialect_name == "postgresql":
        statement = postgresql_insert(ProductImageCleanup).values(**values)
    elif dialect_name == "sqlite":
        statement = sqlite_insert(ProductImageCleanup).values(**values)
    else:
        existing_job = (
            db.query(ProductImageCleanup)
            .filter(ProductImageCleanup.public_id == public_id)
            .first()
        )
        if existing_job is not None:
            return existing_job
        job = ProductImageCleanup(**values)
        try:
            with db.begin_nested():
                db.add(job)
                db.flush()
            return job
        except IntegrityError:
            existing_job = (
                db.query(ProductImageCleanup)
                .filter(ProductImageCleanup.public_id == public_id)
                .first()
            )
            if existing_job is not None:
                return existing_job
            raise

    db.execute(
        statement.on_conflict_do_nothing(
            index_elements=[ProductImageCleanup.public_id]
        )
    )
    return (
        db.query(ProductImageCleanup)
        .filter(ProductImageCleanup.public_id == public_id)
        .one()
    )


def _update_claimed_job(
    db: Session,
    job_id: int,
    lease_token: str,
    *,
    now: datetime,
    status: str,
    last_error: str | None,
    next_attempt_at: datetime | None = None,
    completed: bool = False,
) -> tuple[bool, int]:
    job = (
        db.query(ProductImageCleanup)
        .filter(
            ProductImageCleanup.id == job_id,
            ProductImageCleanup.lease_token == lease_token,
        )
        .first()
    )
    if job is None:
        db.rollback()
        return False, 0

    job.status = status
    job.last_error = last_error
    job.next_attempt_at = next_attempt_at or now
    job.lease_token = None
    job.lease_expires_at = None
    job.updated_at = now
    job.completed_at = now if completed else None
    attempt_count = job.attempt_count
    db.commit()
    return True, attempt_count


def _increment_claimed_attempt(
    db: Session,
    job_id: int,
    lease_token: str,
    *,
    now: datetime,
) -> int | None:
    job = (
        db.query(ProductImageCleanup)
        .filter(
            ProductImageCleanup.id == job_id,
            ProductImageCleanup.lease_token == lease_token,
            ProductImageCleanup.attempt_count < MAX_CLEANUP_ATTEMPTS,
        )
        .with_for_update()
        .first()
    )
    if job is None:
        db.rollback()
        return None

    job.attempt_count += 1
    job.updated_at = now
    attempt_count = job.attempt_count
    db.commit()
    return attempt_count


def process_pending_product_image_cleanups(
    db: Session,
    *,
    batch_size: int = MAX_CLEANUP_BATCH_SIZE,
    cleanup_job_ids: list[int] | None = None,
) -> CleanupBatchResult:
    if batch_size < 1 or batch_size > MAX_CLEANUP_BATCH_SIZE:
        raise ValueError(
            f"batch_size must be between 1 and {MAX_CLEANUP_BATCH_SIZE}."
        )

    now = datetime.now(timezone.utc)
    due_jobs = db.query(ProductImageCleanup).filter(
        or_(
            and_(
                ProductImageCleanup.status == "pending",
                ProductImageCleanup.attempt_count < MAX_CLEANUP_ATTEMPTS,
                ProductImageCleanup.next_attempt_at <= now,
            ),
            and_(
                ProductImageCleanup.status == "processing",
                or_(
                    ProductImageCleanup.lease_expires_at.is_(None),
                    ProductImageCleanup.lease_expires_at <= now,
                ),
            ),
        ),
    )
    if cleanup_job_ids is not None:
        if not cleanup_job_ids:
            return CleanupBatchResult()
        due_jobs = due_jobs.filter(ProductImageCleanup.id.in_(cleanup_job_ids))

    claimed_jobs = (
        due_jobs.order_by(
            ProductImageCleanup.next_attempt_at,
            ProductImageCleanup.id,
        )
        .limit(batch_size)
        .with_for_update(skip_locked=True)
        .all()
    )

    claims: list[tuple[int, str, str]] = []
    result = CleanupBatchResult()
    for job in claimed_jobs:
        if (
            job.status == "processing"
            and job.attempt_count >= MAX_CLEANUP_ATTEMPTS
        ):
            job.status = "failed"
            job.last_error = "attempts_exhausted_after_lease"
            job.lease_token = None
            job.lease_expires_at = None
            job.completed_at = None
            job.updated_at = now
            result.failed += 1
            continue

        lease_token = uuid.uuid4().hex
        job.status = "processing"
        job.lease_token = lease_token
        job.lease_expires_at = now + timedelta(seconds=CLEANUP_LEASE_SECONDS)
        job.updated_at = now
        claims.append((job.id, job.public_id, lease_token))

    db.commit()
    result.claimed = len(claims)

    for job_id, public_id, lease_token in claims:
        is_referenced = (
            db.query(Product.id)
            .filter(Product.image_public_id == public_id)
            .first()
            is not None
        )
        db.rollback()

        if is_referenced:
            updated, _ = _update_claimed_job(
                db,
                job_id,
                lease_token,
                now=now,
                status="pending",
                last_error="referenced_by_product",
                next_attempt_at=now
                + timedelta(seconds=REFERENCE_RECHECK_DELAY_SECONDS),
            )
            if updated:
                result.deferred_referenced += 1
            continue

        attempt_count = _increment_claimed_attempt(
            db,
            job_id,
            lease_token,
            now=now,
        )
        if attempt_count is None:
            continue

        try:
            delete_product_image(public_id)
        except (CloudinaryConfigurationError, ProductImageStorageError) as error:
            current_attempt_count = (
                db.query(ProductImageCleanup.attempt_count)
                .filter(
                    ProductImageCleanup.id == job_id,
                    ProductImageCleanup.lease_token == lease_token,
                )
                .scalar()
            )
            db.rollback()
            if current_attempt_count is None:
                continue

            exhausted = current_attempt_count >= MAX_CLEANUP_ATTEMPTS
            updated, _ = _update_claimed_job(
                db,
                job_id,
                lease_token,
                now=now,
                status="failed" if exhausted else "pending",
                last_error=type(error).__name__,
                next_attempt_at=now
                + timedelta(seconds=retry_delay_seconds(current_attempt_count)),
            )
            if updated:
                if exhausted:
                    result.failed += 1
                else:
                    result.retrying += 1
        else:
            updated, _ = _update_claimed_job(
                db,
                job_id,
                lease_token,
                now=now,
                status="completed",
                last_error=None,
                completed=True,
            )
            if updated:
                result.deleted += 1

    return result
