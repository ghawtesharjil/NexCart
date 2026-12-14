import os
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import coupon_service
from app.models import Coupon, CouponRedemption, Order, User


@pytest.fixture
def postgres_coupon_session():
    database_url = os.getenv("POSTGRES_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("POSTGRES_TEST_DATABASE_URL is not configured")

    engine = create_engine(database_url, pool_pre_ping=True)
    if engine.dialect.name != "postgresql":
        engine.dispose()
        pytest.fail("POSTGRES_TEST_DATABASE_URL must use PostgreSQL")
    if "test" not in (engine.url.database or "").lower():
        engine.dispose()
        pytest.fail(
            "POSTGRES_TEST_DATABASE_URL must target a dedicated test database"
        )

    try:
        with engine.connect() as connection:
            transaction = connection.begin()
            session = Session(
                bind=connection,
                join_transaction_mode="create_savepoint",
                expire_on_commit=False,
            )
            try:
                connection.execute(text("SET LOCAL search_path TO public"))

                status_column = next(
                    (
                        column
                        for column in inspect(connection).get_columns(
                            "coupon_redemptions",
                            schema="public",
                        )
                        if column["name"] == "status"
                    ),
                    None,
                )
                if (
                    status_column is None
                    or status_column["type"].length != 16
                    or status_column["nullable"]
                    or "reserved" not in str(status_column["default"])
                ):
                    pytest.fail(
                        "Apply and verify the coupon schema repair before "
                        "running PostgreSQL workflow tests"
                    )

                constraints = connection.execute(
                    text(
                        """
                        SELECT
                            conname,
                            pg_get_constraintdef(oid) AS definition,
                            convalidated
                        FROM pg_constraint
                        WHERE (
                            conrelid = 'public.coupon_redemptions'::regclass
                            AND conname = 'ck_coupon_redemptions_status'
                        ) OR (
                            conrelid = 'public.orders'::regclass
                            AND conname =
                                'ck_orders_subtotal_discount_nonnegative'
                        )
                        """
                    )
                ).mappings().all()
                constraints_by_name = {
                    constraint["conname"]: constraint
                    for constraint in constraints
                }
                status_check = constraints_by_name.get(
                    "ck_coupon_redemptions_status"
                )
                order_check = constraints_by_name.get(
                    "ck_orders_subtotal_discount_nonnegative"
                )
                if (
                    status_check is None
                    or not status_check["convalidated"]
                    or order_check is None
                    or not order_check["convalidated"]
                ):
                    pytest.fail(
                        "Both validated coupon/order constraints are required "
                        "for PostgreSQL workflow tests"
                    )
                normalized_definition = re.sub(
                    r"::[a-z ]+",
                    "",
                    order_check["definition"].lower(),
                )
                normalized_definition = re.sub(
                    r"[\s()]",
                    "",
                    normalized_definition,
                )
                if normalized_definition != (
                    "checksubtotal_amount>=0anddiscount_amount>=0"
                    "anddiscount_amount<=subtotal_amount"
                ):
                    pytest.fail(
                        "The order accounting constraint has an unexpected "
                        "definition"
                    )
                status_definition = status_check["definition"].lower()
                if not all(
                    value in status_definition
                    for value in ("status", "reserved", "redeemed")
                ):
                    pytest.fail(
                        "The coupon status constraint has an unexpected "
                        "definition"
                    )

                yield session
            finally:
                session.close()
                if transaction.is_active:
                    transaction.rollback()
    finally:
        engine.dispose()


def _new_order(session: Session, user_id: int, *, discount: Decimal) -> Order:
    order = Order(
        user_id=user_id,
        shipping_address="PostgreSQL coupon integration test",
        total_amount=Decimal("100.00") - discount,
        subtotal_amount=Decimal("100.00"),
        discount_amount=discount,
        status="pending",
        payment_status="pending",
    )
    session.add(order)
    session.flush()
    return order


def test_coupon_lifecycle_and_order_check_on_postgresql(
    postgres_coupon_session: Session,
):
    session = postgres_coupon_session
    unique = uuid4().hex
    customer = User(
        full_name="Coupon integration customer",
        email=f"coupon-{unique}@example.test",
        hashed_password="test-hash",
        role="customer",
        is_active=True,
    )
    other_customer = User(
        full_name="Coupon integration customer",
        email=f"coupon-other-{unique}@example.test",
        hashed_password="test-hash",
        role="customer",
        is_active=True,
    )
    session.add_all([customer, other_customer])
    session.flush()

    now = datetime.now(timezone.utc)
    coupon = Coupon(
        code=f"PG{unique[:10].upper()}",
        discount_type="percentage",
        discount_value=Decimal("10.00"),
        minimum_subtotal=Decimal("0.00"),
        starts_at=now - timedelta(days=1),
        max_redemptions=1,
        per_customer_limit=1,
        is_active=True,
    )
    session.add(coupon)
    session.flush()

    validated_coupon, discount = coupon_service.validate_coupon_for_customer(
        session,
        customer_id=customer.id,
        code=coupon.code,
        subtotal=Decimal("100.00"),
    )
    assert validated_coupon.id == coupon.id
    assert discount == Decimal("10.00")

    reserved_order = _new_order(session, customer.id, discount=discount)
    reservation = CouponRedemption(
        coupon_id=coupon.id,
        user_id=customer.id,
        order_id=reserved_order.id,
        discount_amount=discount,
        status="reserved",
    )
    session.add(reservation)
    session.commit()

    with pytest.raises(HTTPException) as limit_error:
        coupon_service.validate_coupon_for_customer(
            session,
            customer_id=other_customer.id,
            code=coupon.code,
            subtotal=Decimal("100.00"),
        )
    assert limit_error.value.status_code == 409

    coupon_service.redeem_coupon_for_order(session, reserved_order.id)
    session.commit()
    session.refresh(reservation)
    assert reservation.status == "redeemed"
    counts = coupon_service.format_coupon(session, coupon)
    assert counts["redemption_count"] == 1
    assert counts["reservation_count"] == 0

    release_coupon = Coupon(
        code=f"PR{unique[:10].upper()}",
        discount_type="fixed",
        discount_value=Decimal("5.00"),
        minimum_subtotal=Decimal("0.00"),
        starts_at=now - timedelta(days=1),
        max_redemptions=5,
        per_customer_limit=2,
        is_active=True,
    )
    session.add(release_coupon)
    session.flush()
    release_order = _new_order(
        session,
        other_customer.id,
        discount=Decimal("5.00"),
    )
    session.add(
        CouponRedemption(
            coupon_id=release_coupon.id,
            user_id=other_customer.id,
            order_id=release_order.id,
            discount_amount=Decimal("5.00"),
            status="reserved",
        )
    )
    session.commit()

    coupon_service.release_coupon_reservation(session, release_order.id)
    session.commit()
    assert (
        session.query(CouponRedemption)
        .filter(CouponRedemption.order_id == release_order.id)
        .first()
        is None
    )

    invalid_order = Order(
        user_id=customer.id,
        shipping_address="Invalid accounting test",
        total_amount=Decimal("100.00"),
        subtotal_amount=Decimal("50.00"),
        discount_amount=Decimal("60.00"),
        status="pending",
        payment_status="pending",
    )
    with pytest.raises(IntegrityError):
        with session.begin_nested():
            session.add(invalid_order)
            session.flush()
