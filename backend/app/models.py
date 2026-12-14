
from datetime import datetime, timedelta, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    func,
    Column,
    CheckConstraint,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    Numeric,
    ForeignKey,
    ForeignKeyConstraint,
    PrimaryKeyConstraint,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import relationship
from pgvector.sqlalchemy import Vector

from app.database import Base


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)

    name = Column(String(150), nullable=False)

    description = Column(Text, nullable=True)

    price = Column(Numeric(10, 2), nullable=False)

    stock = Column(Integer, default=0, nullable=False)

    category = Column(String(100), nullable=False)

    image_url = Column(Text, nullable=True)

    image_public_id = Column(String(255), nullable=True)

    # Link product to its vendor
    vendor_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=True
    )

    # Relationship with User model
    vendor = relationship(
        "User",
        back_populates="products"
    )

    # Relationship with CartItem
    cart_items = relationship(
    "CartItem",
    back_populates="product"
    )

    wishlist_items = relationship(
        "WishlistItem",
        back_populates="product",
        cascade="all, delete-orphan",
    )


class ProductEmbedding(Base):
    __tablename__ = "product_embeddings"
    __table_args__ = (
        PrimaryKeyConstraint(
            "product_id",
            "model_id",
            name="pk_product_embeddings",
        ),
        CheckConstraint(
            "embedding_dimensions = 384",
            name="ck_product_embeddings_dimensions",
        ),
    )

    product_id = Column(
        Integer,
        ForeignKey(
            "products.id",
            name="fk_product_embeddings_product",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    model_id = Column(String(255), nullable=False)
    embedding_dimensions = Column(SmallInteger, nullable=False)
    content_fingerprint = Column(String(64), nullable=False)
    embedding = Column(Vector(384), nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class ProductKnowledge(Base):
    __tablename__ = "product_knowledge"
    __table_args__ = (
        CheckConstraint(
            "doc_type IN ('product', 'policy')",
            name="ck_product_knowledge_doc_type",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(
        Integer,
        ForeignKey("products.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    doc_type = Column(String(16), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    content = Column(Text, nullable=False)
    in_stock = Column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    embedding = Column(Vector(384), nullable=False)


class ProductImageCleanup(Base):
    __tablename__ = "product_image_cleanup_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'processing', 'completed', 'failed')",
            name="ck_product_image_cleanup_status",
        ),
        CheckConstraint(
            "attempt_count >= 0",
            name="ck_product_image_cleanup_attempt_count",
        ),
        CheckConstraint(
            "manual_requeue_count >= 0",
            name="ck_product_image_cleanup_manual_requeues",
        ),
        Index(
            "ix_product_image_cleanup_due",
            "status",
            "next_attempt_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    public_id = Column(String(255), nullable=False, unique=True)
    status = Column(String(20), nullable=False, default="pending")
    attempt_count = Column(Integer, nullable=False, default=0)
    manual_requeue_count = Column(Integer, nullable=False, default=0)
    last_error = Column(Text, nullable=True)
    next_attempt_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    lease_token = Column(String(36), nullable=True)
    lease_expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    completed_at = Column(DateTime(timezone=True), nullable=True)


class ProductImageCleanupRequeueAudit(Base):
    __tablename__ = "product_image_cleanup_requeue_audits"
    __table_args__ = (
        CheckConstraint(
            "previous_attempt_count >= 0",
            name="ck_product_image_cleanup_requeue_previous_attempts",
        ),
        Index(
            "ix_product_image_cleanup_requeue_job_time",
            "cleanup_job_id",
            "requeued_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    cleanup_job_id = Column(
        Integer,
        ForeignKey("product_image_cleanup_jobs.id", ondelete="CASCADE"),
        nullable=False,
    )
    admin_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    previous_attempt_count = Column(Integer, nullable=False)
    previous_error_code = Column(String(64), nullable=True)
    requeued_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)

    full_name = Column(String(150), nullable=False)

    email = Column(
        String(255),
        unique=True,
        index=True,
        nullable=False
    )

    hashed_password = Column(String(255), nullable=False)

    role = Column(String(20), default="customer", nullable=False)

    is_active = Column(Boolean, default=True, nullable=False)

    vendor_status = Column(String(20), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    # One user can have multiple products
    products = relationship(
        "Product",
        back_populates="vendor"
    )

    # One user can have one vendor profile
    vendor_profile = relationship(
        "VendorProfile",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan"
    )

    # One user can have one shopping cart
    cart = relationship(
    "Cart",
    back_populates="user",
    uselist=False,
    cascade="all, delete-orphan"
    )

    wishlists = relationship(
        "Wishlist",
        back_populates="user",
        cascade="all, delete-orphan",
    )


class VendorProfile(Base):
    __tablename__ = "vendor_profiles"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        unique=True,
        nullable=False,
        index=True
    )

    business_name = Column(String(150), nullable=False)

    business_description = Column(Text, nullable=True)

    contact_phone = Column(String(20), nullable=False)

    business_address = Column(Text, nullable=False)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False
    )

    # Link this profile back to its user
    user = relationship(
        "User",
        back_populates="vendor_profile"
    )


# -----------------------------
# Shopping Cart Model
# -----------------------------

class Cart(Base):
    __tablename__ = "carts"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        unique=True,
        nullable=False,
        index=True
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False
    )

    # Link cart to its customer
    user = relationship(
        "User",
        back_populates="cart"
    )

    # One cart can contain multiple items
    items = relationship(
        "CartItem",
        back_populates="cart",
        cascade="all, delete-orphan"
    )


# -----------------------------
# Shopping Cart Item Model
# -----------------------------

class CartItem(Base):
    __tablename__ = "cart_items"

    __table_args__ = (
        UniqueConstraint(
            "cart_id",
            "product_id",
            name="uq_cart_product"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)

    cart_id = Column(
        Integer,
        ForeignKey("carts.id"),
        nullable=False,
        index=True
    )

    product_id = Column(
        Integer,
        ForeignKey("products.id"),
        nullable=False,
        index=True
    )

    quantity = Column(
        Integer,
        nullable=False,
        default=1
    )

    # Link item to its cart
    cart = relationship(
        "Cart",
        back_populates="items"
    )

    # Link item to its product
    product = relationship(
        "Product",
        back_populates="cart_items"
    )


class Wishlist(Base):
    __tablename__ = "wishlists"
    __table_args__ = (
        CheckConstraint(
            "length(trim(name)) BETWEEN 1 AND 80",
            name="ck_wishlists_name_length",
        ),
        Index(
            "uq_wishlists_user_name_ci",
            "user_id",
            func.lower(text("name")),
            unique=True,
        ),
        Index(
            "uq_wishlists_default_per_user",
            "user_id",
            unique=True,
            postgresql_where=text("is_default = true"),
            sqlite_where=text("is_default = 1"),
        ),
        Index("ix_wishlists_user_updated_at", "user_id", "updated_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    name = Column(String(80), nullable=False)
    is_default = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user = relationship("User", back_populates="wishlists")
    items = relationship(
        "WishlistItem",
        back_populates="wishlist",
        cascade="all, delete-orphan",
        order_by="WishlistItem.created_at.desc()",
    )


class WishlistItem(Base):
    __tablename__ = "wishlist_items"
    __table_args__ = (
        UniqueConstraint(
            "wishlist_id",
            "product_id",
            name="uq_wishlist_items_wishlist_product",
        ),
        CheckConstraint(
            "product_id > 0",
            name="ck_wishlist_items_product_id_positive",
        ),
        Index(
            "ix_wishlist_items_wishlist_created_at",
            "wishlist_id",
            "created_at",
        ),
        Index("ix_wishlist_items_product_id", "product_id"),
    )

    id = Column(Integer, primary_key=True)
    wishlist_id = Column(
        Integer,
        ForeignKey("wishlists.id", ondelete="CASCADE"),
        nullable=False,
    )
    product_id = Column(
        Integer,
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
    )
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    wishlist = relationship("Wishlist", back_populates="items")
    product = relationship("Product", back_populates="wishlist_items")


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint(
            "subtotal_amount >= 0 "
            "AND discount_amount >= 0 "
            "AND discount_amount <= subtotal_amount",
            name="ck_orders_subtotal_discount_nonnegative",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False,
        index=True
    )

    shipping_address = Column(Text, nullable=False)

    total_amount = Column(Numeric(10, 2), nullable=False)
    subtotal_amount = Column(
        Numeric(10, 2),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    discount_amount = Column(
        Numeric(10, 2),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    delivery_fee = Column(
        Numeric(10, 2),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    coupon_code = Column(String(32), nullable=True)

    status = Column(
        String(30),
        default="pending",
        nullable=False
    )

    payment_status = Column(
        String(30),
        default="pending",
        nullable=False
    )

    razorpay_order_id = Column(
        String(100),
        nullable=True,
        unique=True
    )

    razorpay_payment_id = Column(
        String(100),
        nullable=True,
        unique=True
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False
    )
    delivered_at = Column(DateTime(timezone=True), nullable=True)

    items = relationship(
        "OrderItem",
        back_populates="order",
        cascade="all, delete-orphan"
    )

    refund_operation = relationship(
        "PaymentRefund",
        back_populates="order",
        uselist=False
    )
    status_events = relationship(
        "OrderStatusEvent",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="OrderStatusEvent.created_at",
    )
    return_request = relationship(
        "ReturnRequest",
        back_populates="order",
        uselist=False,
    )

    @property
    def customer_can_cancel(self) -> bool:
        return (
            self.status == "pending"
            and self.payment_status == "pending"
            and self.razorpay_order_id is None
        )

    @property
    def has_payment_session(self) -> bool:
        return self.razorpay_order_id is not None

    @property
    def customer_can_request_return(self) -> bool:
        if (
            self.status != "delivered"
            or self.payment_status != "paid"
            or self.delivered_at is None
            or self.return_request is not None
        ):
            return False
        delivered_at = self.delivered_at
        if delivered_at.tzinfo is None:
            delivered_at = delivered_at.replace(tzinfo=timezone.utc)
        return datetime.now(timezone.utc) <= delivered_at + timedelta(days=7)

    @property
    def refund(self):
        return self.refund_operation


class RazorpayWebhookEvent(Base):
    __tablename__ = "razorpay_webhook_events"
    __table_args__ = (
        Index(
            "ix_razorpay_webhook_events_order",
            "razorpay_order_id",
        ),
        Index(
            "ix_razorpay_webhook_events_review",
            "manual_review_required",
            postgresql_where=text("manual_review_required = TRUE"),
            sqlite_where=text("manual_review_required = 1"),
        ),
        Index(
            "uq_razorpay_webhook_events_capture_payment",
            "payment_id",
            unique=True,
            postgresql_where=text(
                "payment_id IS NOT NULL AND event_type = 'payment.captured'"
            ),
            sqlite_where=text(
                "payment_id IS NOT NULL AND event_type = 'payment.captured'"
            ),
        ),
    )

    event_id = Column(String(255), primary_key=True)
    event_type = Column(String(80), nullable=False)
    razorpay_order_id = Column(String(100), nullable=True)
    payment_id = Column(String(100), nullable=True)
    manual_review_required = Column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    review_reason = Column(Text, nullable=True)
    received_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class OrderItem(Base):
    __tablename__ = "order_items"

    id = Column(Integer, primary_key=True, index=True)

    order_id = Column(
        Integer,
        ForeignKey("orders.id"),
        nullable=False,
        index=True
    )

    product_id = Column(
        Integer,
        ForeignKey("products.id"),
        nullable=False,
        index=True
    )

    product_name = Column(String(150), nullable=False)

    quantity = Column(Integer, nullable=False)

    unit_price = Column(Numeric(10, 2), nullable=False)

    line_total = Column(Numeric(10, 2), nullable=False)

    order = relationship(
        "Order",
        back_populates="items"
    )


class PaymentRefund(Base):
    __tablename__ = "payment_refunds"
    __table_args__ = (
        CheckConstraint(
            "amount > 0",
            name="ck_payment_refunds_amount_positive",
        ),
        CheckConstraint(
            "captured_amount > 0",
            name="ck_payment_refunds_captured_amount_positive",
        ),
        CheckConstraint(
            "currency = 'INR'",
            name="ck_payment_refunds_currency_inr",
        ),
        CheckConstraint(
            "status IN ('pending', 'processed', 'failed', 'unknown')",
            name="ck_payment_refunds_status",
        ),
        Index(
            "ix_payment_refunds_status_updated",
            "status",
            "updated_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
    )
    payment_id = Column(String(100), nullable=False, unique=True)
    razorpay_refund_id = Column(String(100), nullable=True, unique=True)
    amount = Column(Integer, nullable=False)
    captured_amount = Column(Integer, nullable=False)
    currency = Column(String(3), nullable=False, default="INR")
    status = Column(String(16), nullable=False, default="pending")
    idempotency_key = Column(String(64), nullable=False, unique=True)
    receipt = Column(String(64), nullable=False, unique=True)
    request_body = Column(Text, nullable=False)
    initiated_by_admin_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    last_error_code = Column(String(64), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    provider_created_at = Column(DateTime(timezone=True), nullable=True)
    last_checked_at = Column(DateTime(timezone=True), nullable=True)
    processed_at = Column(DateTime(timezone=True), nullable=True)

    order = relationship("Order", back_populates="refund_operation")
    audit_history = relationship(
        "PaymentRefundAudit",
        back_populates="refund",
        order_by="PaymentRefundAudit.id",
    )


class PaymentRefundAudit(Base):
    __tablename__ = "payment_refund_audits"
    __table_args__ = (
        Index(
            "ix_payment_refund_audits_refund_time",
            "refund_id",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    refund_id = Column(
        Integer,
        ForeignKey("payment_refunds.id", ondelete="RESTRICT"),
        nullable=False,
    )
    event_type = Column(String(40), nullable=False)
    previous_status = Column(String(16), nullable=True)
    new_status = Column(String(16), nullable=True)
    admin_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    error_code = Column(String(64), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    refund = relationship("PaymentRefund", back_populates="audit_history")


class ProductReview(Base):
    __tablename__ = "product_reviews"
    __table_args__ = (
        CheckConstraint(
            "rating BETWEEN 1 AND 5",
            name="ck_product_reviews_rating",
        ),
        CheckConstraint(
            "length(trim(body)) BETWEEN 1 AND 2000",
            name="ck_product_reviews_body_length",
        ),
        UniqueConstraint(
            "user_id",
            "product_id",
            name="uq_product_reviews_user_product",
        ),
        Index(
            "ix_product_reviews_product_created",
            "product_id",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    product_id = Column(
        Integer,
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    order_item_id = Column(
        Integer,
        ForeignKey("order_items.id", ondelete="RESTRICT"),
        nullable=False,
    )
    rating = Column(Integer, nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Coupon(Base):
    __tablename__ = "coupons"
    __table_args__ = (
        CheckConstraint(
            "code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'",
            name="ck_coupons_code_format",
        ).ddl_if(dialect="postgresql"),
        CheckConstraint(
            "discount_type IN ('fixed', 'percentage')",
            name="ck_coupons_discount_type",
        ),
        CheckConstraint(
            "discount_value > 0",
            name="ck_coupons_discount_value_positive",
        ),
        CheckConstraint(
            "discount_type != 'percentage' OR discount_value <= 100",
            name="ck_coupons_percentage_max",
        ),
        CheckConstraint(
            "minimum_subtotal >= 0",
            name="ck_coupons_minimum_subtotal",
        ),
        CheckConstraint(
            "max_redemptions IS NULL OR max_redemptions > 0",
            name="ck_coupons_max_redemptions",
        ),
        CheckConstraint(
            "per_customer_limit > 0",
            name="ck_coupons_per_customer_limit",
        ),
        CheckConstraint(
            "expires_at IS NULL OR expires_at > starts_at",
            name="ck_coupons_expiry_after_start",
        ),
        Index("uq_coupons_code_ci", func.lower(text("code")), unique=True),
    )

    id = Column(Integer, primary_key=True)
    code = Column(String(32), nullable=False)
    discount_type = Column(String(12), nullable=False)
    discount_value = Column(Numeric(10, 2), nullable=False)
    minimum_subtotal = Column(
        Numeric(10, 2),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    starts_at = Column(DateTime(timezone=True), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    max_redemptions = Column(Integer, nullable=True)
    per_customer_limit = Column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    is_active = Column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    created_by_admin_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class CouponRedemption(Base):
    __tablename__ = "coupon_redemptions"
    __table_args__ = (
        UniqueConstraint("order_id", name="uq_coupon_redemptions_order"),
        CheckConstraint(
            "status IN ('reserved', 'redeemed')",
            name="ck_coupon_redemptions_status",
        ),
        CheckConstraint(
            "discount_amount > 0",
            name="ck_coupon_redemptions_discount_positive",
        ),
        Index(
            "ix_coupon_redemptions_coupon_user",
            "coupon_id",
            "user_id",
        ),
    )

    id = Column(Integer, primary_key=True)
    coupon_id = Column(
        Integer,
        ForeignKey("coupons.id", ondelete="RESTRICT"),
        nullable=False,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="RESTRICT"),
        nullable=False,
    )
    discount_amount = Column(Numeric(10, 2), nullable=False)
    status = Column(
        String(16),
        nullable=False,
        default="reserved",
        server_default=text("'reserved'"),
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class OrderStatusEvent(Base):
    __tablename__ = "order_status_events"
    __table_args__ = (
        CheckConstraint(
            "new_status IN ('pending', 'processing', 'shipped', 'delivered', 'cancelled')",
            name="ck_order_status_events_new_status",
        ),
        Index(
            "ix_order_status_events_order_time",
            "order_id",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    previous_status = Column(String(30), nullable=True)
    new_status = Column(String(30), nullable=False)
    actor_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    order = relationship("Order", back_populates="status_events")


class ReturnRequest(Base):
    __tablename__ = "return_requests"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'refund_pending', 'refunded', 'refund_failed', 'rejected')",
            name="ck_return_requests_status",
        ),
        CheckConstraint(
            "length(trim(reason)) BETWEEN 3 AND 80",
            name="ck_return_requests_reason_length",
        ),
        CheckConstraint(
            "length(trim(details)) BETWEEN 10 AND 2000",
            name="ck_return_requests_details_length",
        ),
        Index(
            "uq_return_requests_active_order",
            "order_id",
            unique=True,
            sqlite_where=text("status != 'rejected'"),
            postgresql_where=text("status <> 'rejected'"),
        ),
        Index(
            "ix_return_requests_status_created",
            "status",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="RESTRICT"),
        nullable=False,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    reason = Column(String(80), nullable=False)
    details = Column(Text, nullable=False)
    rejection_reason = Column(Text, nullable=True)
    status = Column(
        String(20),
        nullable=False,
        default="pending",
        server_default=text("'pending'"),
    )
    decided_by_admin_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    payment_refund_id = Column(
        Integer,
        ForeignKey("payment_refunds.id", ondelete="RESTRICT"),
        nullable=True,
        unique=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    decided_at = Column(DateTime(timezone=True), nullable=True)

    order = relationship("Order", back_populates="return_request")


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "category IN ('order', 'return', 'refund')",
            name="ck_notifications_category",
        ),
        Index(
            "ix_notifications_user_created",
            "user_id",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    category = Column(String(16), nullable=False)
    title = Column(String(120), nullable=False)
    body = Column(String(500), nullable=False)
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    read_at = Column(DateTime(timezone=True), nullable=True)


class ChatSession(Base):
    __tablename__ = "chat_sessions"
    __table_args__ = (
        UniqueConstraint(
            "session_id",
            "user_id",
            name="uq_chat_sessions_session_user",
        ),
        Index("ix_chat_sessions_user_updated", "user_id", "updated_at"),
    )

    session_id = Column(String(36), primary_key=True)
    user_id = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_chat_sessions_user",
            ondelete="CASCADE",
        ),
        nullable=False,
        index=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    messages = relationship(
        "ChatMessage",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="ChatMessage.created_at",
    )


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    __table_args__ = (
        ForeignKeyConstraint(
            ["session_id", "user_id"],
            ["chat_sessions.session_id", "chat_sessions.user_id"],
            name="fk_chat_messages_session_owner",
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "role IN ('user', 'assistant')",
            name="ck_chat_messages_role",
        ),
        Index(
            "ix_chat_messages_session_created",
            "session_id",
            "created_at",
            "id",
        ),
        Index(
            "ix_chat_messages_user_session_created",
            "user_id",
            "session_id",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_chat_messages_user",
            ondelete="CASCADE",
        ),
        nullable=False,
        index=True,
    )
    session_id = Column(String(36), nullable=False, index=True)
    role = Column(String(16), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    session = relationship("ChatSession", back_populates="messages")


class ChatRateLimit(Base):
    __tablename__ = "chat_rate_limits"
    __table_args__ = (
        CheckConstraint(
            "request_count >= 0",
            name="ck_chat_rate_limits_request_count",
        ),
    )

    user_id = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_chat_rate_limits_user",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )
    window_started_at = Column(DateTime(timezone=True), nullable=False)
    request_count = Column(Integer, nullable=False)
