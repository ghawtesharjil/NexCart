from datetime import datetime
from uuid import UUID
from pydantic import EmailStr
from typing import Literal
from datetime import datetime
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StrictStr,
    field_validator,
    model_validator,
)
from typing import Optional
from decimal import Decimal

MAX_SEMANTIC_PRODUCT_PRICE = Decimal("99999999.99")


class ProductCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    description: Optional[str] = None
    price: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    stock: int = Field(default=0, ge=0)
    category: str = Field(min_length=1, max_length=100)

    @field_validator("name", "category")
    @classmethod
    def require_nonblank_product_text(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Product name and category cannot be blank.")
        return normalized


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    description: Optional[str] = None
    price: Optional[Decimal] = Field(
        default=None,
        gt=0,
        max_digits=10,
        decimal_places=2,
    )
    stock: Optional[int] = Field(default=None, ge=0)
    category: Optional[str] = Field(default=None, min_length=1, max_length=100)

    @model_validator(mode="before")
    @classmethod
    def reject_null_nonnullable_fields(cls, values):
        if isinstance(values, dict):
            null_fields = [
                field
                for field in ("name", "price", "stock", "category")
                if field in values and values[field] is None
            ]
            if null_fields:
                raise ValueError(
                    f"These product fields cannot be null: {', '.join(null_fields)}."
                )
        return values

    @field_validator("name", "category")
    @classmethod
    def require_nonblank_product_text(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            raise ValueError("Product name and category cannot be blank.")
        return normalized

    
class ProductResponse(ProductCreate):
    id: int
    vendor_id: Optional[int] = None
    image_url: Optional[str] = None
    price: float
    model_config = ConfigDict(from_attributes=True)


class ProductCatalogResponse(BaseModel):
    items: list[ProductResponse]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=100)
    total_pages: int = Field(ge=1)


class ProductCategoryResponse(BaseModel):
    name: str
    count: int = Field(ge=0)


class SemanticProductSearchRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    query: StrictStr = Field(min_length=1, max_length=4000)
    category: Optional[str] = Field(default=None, max_length=100)
    min_price: Optional[Decimal] = Field(
        default=None,
        ge=0,
        le=MAX_SEMANTIC_PRODUCT_PRICE,
    )
    max_price: Optional[Decimal] = Field(
        default=None,
        ge=0,
        le=MAX_SEMANTIC_PRODUCT_PRICE,
    )
    in_stock: Optional[bool] = True
    page: int = Field(default=1, ge=1, le=50)
    page_size: int = Field(default=5, ge=1, le=20)

    @field_validator("query")
    @classmethod
    def require_nonblank_query(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("A non-empty search query is required.")
        return value

    @model_validator(mode="after")
    def require_valid_price_range(self):
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError("Minimum price cannot exceed maximum price.")
        return self


class SemanticProductMatch(BaseModel):
    product: ProductResponse
    similarity: float = Field(ge=0, le=1)


class SemanticProductSearchResponse(BaseModel):
    items: list[SemanticProductMatch]
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=20)
    has_more: bool


class ProductImageOperationResponse(BaseModel):
    product: ProductResponse
    cleanup_warning: Optional[str] = None


class ProductImageCleanupRetryResponse(BaseModel):
    claimed: int
    deleted: int
    retrying: int
    failed: int
    deferred_referenced: int


class ProductImageCleanupRequeueAuditResponse(BaseModel):
    admin_user_id: Optional[int] = None
    previous_attempt_count: int
    previous_error_code: Optional[str] = None
    requeued_at: datetime


class ProductImageCleanupJobResponse(BaseModel):
    id: int
    public_id: str
    status: Literal["pending", "processing", "completed", "failed"]
    attempt_count: int
    manual_requeue_count: int
    last_error_code: Optional[str] = None
    next_attempt_at: datetime
    lease_expires_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    completed_at: Optional[datetime] = None
    requeue_history: list[ProductImageCleanupRequeueAuditResponse] = Field(
        default_factory=list
    )


class UserRegister(BaseModel):
    full_name: str = Field(min_length=1, max_length=150)
    email: EmailStr
    password: str = Field(min_length=8)
    role: Literal["customer", "vendor"] = "customer"

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Name must not be blank.")
        return normalized


class UserResponse(BaseModel):
    id: int
    full_name: str
    email: EmailStr
    role: str
    is_active: bool
    vendor_status: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class UserLogin(BaseModel):
    email: EmailStr
    password: str


class CustomerProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=1, max_length=150)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Name must not be blank.")
        return normalized


# -----------------------------
# Vendor Profile Schemas
# -----------------------------

class VendorProfileCreate(BaseModel):
    business_name: str = Field(min_length=2, max_length=150)
    business_description: Optional[str] = None
    contact_phone: str = Field(min_length=7, max_length=20)
    business_address: str = Field(min_length=5)


class VendorProfileUpdate(BaseModel):
    business_name: Optional[str] = Field(
        default=None,
        min_length=2,
        max_length=150
    )
    business_description: Optional[str] = None
    contact_phone: Optional[str] = Field(
        default=None,
        min_length=7,
        max_length=20
    )
    business_address: Optional[str] = Field(
        default=None,
        min_length=5
    )

    @model_validator(mode="before")
    @classmethod
    def reject_null_required_fields(cls, values):
        if isinstance(values, dict):
            null_fields = [
                field
                for field in (
                    "business_name",
                    "contact_phone",
                    "business_address",
                )
                if field in values and values[field] is None
            ]
            if null_fields:
                raise ValueError(
                    "These vendor profile fields cannot be null: "
                    f"{', '.join(null_fields)}."
                )
        return values


class VendorProfileResponse(BaseModel):
    id: int
    user_id: int
    business_name: str
    business_description: Optional[str] = None
    contact_phone: str
    business_address: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# -----------------------------
# Admin Vendor Schemas
# -----------------------------

class AdminVendorResponse(BaseModel):
    id: int
    full_name: str
    email: EmailStr
    is_active: bool
    vendor_status: Optional[str] = None
    created_at: datetime
    vendor_profile: Optional[VendorProfileResponse] = None

    model_config = ConfigDict(from_attributes=True)


# -----------------------------
# Shopping Cart Schemas
# -----------------------------

class CartItemAdd(BaseModel):
    product_id: int = Field(gt=0)
    quantity: int = Field(default=1, gt=0)


class CartItemUpdate(BaseModel):
    quantity: int = Field(gt=0)


class CartItemResponse(BaseModel):
    id: int
    product_id: int
    product_name: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal


class CartResponse(BaseModel):
    id: int
    user_id: int
    items: list[CartItemResponse]
    total_amount: Decimal
    delivery_fee: Decimal
    estimated_total_amount: Decimal


class WishlistNameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Wishlist name cannot be blank.")
        return normalized


class WishlistCreateRequest(WishlistNameRequest):
    pass


class WishlistRenameRequest(WishlistNameRequest):
    pass


class WishlistItemAddRequest(BaseModel):
    product_id: StrictInt = Field(gt=0)


class WishlistItemMoveRequest(BaseModel):
    target_wishlist_id: StrictInt = Field(gt=0)


class WishlistMergeRequest(BaseModel):
    product_ids: list[StrictInt] = Field(min_length=1, max_length=500)

    @field_validator("product_ids")
    @classmethod
    def require_positive_product_ids(cls, values: list[int]) -> list[int]:
        if any(product_id <= 0 for product_id in values):
            raise ValueError("Product IDs must be positive integers.")
        return values


class WishlistSummaryResponse(BaseModel):
    id: int
    name: str
    is_default: bool
    item_count: int = Field(ge=0, le=500)
    product_ids: list[int]
    created_at: datetime
    updated_at: datetime


class WishlistItemResponse(BaseModel):
    product_id: int
    created_at: datetime
    product: Optional[ProductResponse] = None
    is_available: bool


class WishlistDetailResponse(WishlistSummaryResponse):
    items: list[WishlistItemResponse]
    total: int = Field(ge=0, le=500)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=100)
    total_pages: int = Field(ge=1)


class WishlistMergeResponse(BaseModel):
    wishlist: WishlistDetailResponse
    accepted_product_ids: list[int]
    unavailable_product_ids: list[int]


class ProductReviewCreate(BaseModel):
    product_id: StrictInt = Field(gt=0)
    rating: int = Field(ge=1, le=5)
    body: str = Field(min_length=1, max_length=2000)

    @field_validator("body")
    @classmethod
    def normalize_review_body(cls, value: str) -> str:
        body = value.strip()
        if not body:
            raise ValueError("Review text cannot be blank.")
        return body


class ProductReviewUpdate(BaseModel):
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    body: Optional[str] = Field(default=None, min_length=1, max_length=2000)

    @field_validator("body")
    @classmethod
    def normalize_review_body(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        body = value.strip()
        if not body:
            raise ValueError("Review text cannot be blank.")
        return body

    @model_validator(mode="after")
    def require_review_changes(self):
        if self.rating is None and self.body is None:
            raise ValueError("Provide a rating or review text to update.")
        return self


class ProductReviewResponse(BaseModel):
    id: int
    product_id: int
    rating: int = Field(ge=1, le=5)
    body: str
    verified_purchase: bool = True
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProductReviewListResponse(BaseModel):
    items: list[ProductReviewResponse]
    average_rating: Optional[Decimal] = None
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=100)
    total_pages: int = Field(ge=1)


class CouponCreate(BaseModel):
    code: str = Field(
        min_length=3,
        max_length=32,
        pattern=r"^[A-Z0-9][A-Z0-9_-]{2,31}$",
    )
    discount_type: Literal["fixed", "percentage"]
    discount_value: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    minimum_subtotal: Decimal = Field(default=Decimal("0"), ge=0, max_digits=10, decimal_places=2)
    starts_at: datetime
    expires_at: Optional[datetime] = None
    max_redemptions: Optional[int] = Field(default=None, ge=1)
    per_customer_limit: int = Field(default=1, ge=1)
    is_active: bool = True

    @field_validator("code", mode="before")
    @classmethod
    def normalize_coupon_code(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("starts_at", "expires_at")
    @classmethod
    def require_timezone_aware_coupon_dates(
        cls,
        value: Optional[datetime],
    ) -> Optional[datetime]:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Coupon dates must include a timezone.")
        return value

    @model_validator(mode="after")
    def validate_coupon_rules(self):
        if self.discount_type == "percentage" and self.discount_value > 100:
            raise ValueError("Percentage discounts cannot exceed 100.")
        if self.expires_at is not None and self.expires_at <= self.starts_at:
            raise ValueError("Coupon expiry must be after its start date.")
        return self


class CouponUpdate(CouponCreate):
    pass


class CouponActiveUpdate(BaseModel):
    is_active: bool


class CouponResponse(BaseModel):
    id: int
    code: str
    discount_type: Literal["fixed", "percentage"]
    discount_value: Decimal
    minimum_subtotal: Decimal
    starts_at: datetime
    expires_at: Optional[datetime] = None
    max_redemptions: Optional[int] = None
    per_customer_limit: int
    is_active: bool
    redemption_count: int = Field(ge=0)
    reservation_count: int = Field(ge=0)
    created_at: datetime
    updated_at: datetime


class CouponValidationRequest(BaseModel):
    code: str = Field(min_length=3, max_length=32)

    @field_validator("code")
    @classmethod
    def normalize_coupon_code(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not normalized:
            raise ValueError("Coupon code cannot be blank.")
        return normalized


class CouponValidationResponse(BaseModel):
    code: str
    subtotal_amount: Decimal
    discount_amount: Decimal
    delivery_fee: Decimal
    total_amount: Decimal


class ReturnRequestCreate(BaseModel):
    order_id: StrictInt = Field(gt=0)
    reason: str = Field(min_length=3, max_length=80)
    details: str = Field(min_length=10, max_length=2000)

    @field_validator("reason", "details")
    @classmethod
    def trim_return_text(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Return request details cannot be blank.")
        return normalized


class ReturnRequestDecision(BaseModel):
    decision: Literal["approve", "reject"]
    rejection_reason: Optional[str] = Field(default=None, min_length=5, max_length=500)

    @field_validator("rejection_reason")
    @classmethod
    def normalize_rejection_reason(
        cls,
        value: Optional[str],
    ) -> Optional[str]:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            raise ValueError("A rejection reason cannot be blank.")
        return normalized

    @model_validator(mode="after")
    def require_rejection_reason(self):
        if self.decision == "reject" and self.rejection_reason is None:
            raise ValueError("A reason is required when rejecting a return.")
        if self.decision == "approve" and self.rejection_reason is not None:
            raise ValueError("Do not provide a rejection reason when approving.")
        return self


class ReturnPaymentRefundResponse(BaseModel):
    amount: int
    currency: str
    status: Literal["pending", "processed", "failed", "unknown"]
    created_at: datetime
    processed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ReturnRequestResponse(BaseModel):
    id: int
    order_id: int
    status: Literal[
        "pending",
        "refund_pending",
        "refunded",
        "refund_failed",
        "rejected",
    ]
    reason: str
    details: str
    rejection_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    decided_at: Optional[datetime] = None
    payment_refund: Optional[ReturnPaymentRefundResponse] = None


class OrderStatusEventResponse(BaseModel):
    id: int
    previous_status: Optional[str] = None
    new_status: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class OrderTrackingResponse(BaseModel):
    order_id: int
    current_status: str
    delivered_at: Optional[datetime] = None
    events: list[OrderStatusEventResponse]


class NotificationResponse(BaseModel):
    id: int
    category: Literal["order", "return", "refund"]
    title: str
    body: str
    order_id: Optional[int] = None
    created_at: datetime
    read_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class NotificationListResponse(BaseModel):
    items: list[NotificationResponse]
    unread_count: int = Field(ge=0)
    next_cursor: Optional[int] = None


# -----------------------------
# Order Schemas
# -----------------------------

class OrderCreate(BaseModel):
    shipping_address: str = Field(min_length=10, max_length=1000)
    coupon_code: Optional[str] = Field(default=None, min_length=3, max_length=32)

    @field_validator("coupon_code")
    @classmethod
    def normalize_coupon_code(cls, value: Optional[str]) -> Optional[str]:
        return value.strip().upper() if value is not None else None


class OrderItemResponse(BaseModel):
    id: int
    product_id: int
    product_name: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal

    model_config = ConfigDict(from_attributes=True)


class OrderRefundResponse(BaseModel):
    id: int
    payment_id: str
    razorpay_refund_id: Optional[str] = None
    amount: int
    captured_amount: int
    currency: str
    status: Literal["pending", "processed", "failed", "unknown"]
    created_at: datetime
    updated_at: datetime
    processed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class PaymentRefundAuditResponse(BaseModel):
    id: int
    event_type: str
    previous_status: Optional[str] = None
    new_status: Optional[str] = None
    admin_user_id: Optional[int] = None
    error_code: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AdminPaymentRefundResponse(OrderRefundResponse):
    order_id: int
    initiated_by_admin_id: Optional[int] = None
    last_error_code: Optional[str] = None
    last_checked_at: Optional[datetime] = None
    audit_history: list[PaymentRefundAuditResponse] = Field(
        default_factory=list
    )


class OrderResponse(BaseModel):
    id: int
    user_id: int
    shipping_address: str
    total_amount: Decimal
    subtotal_amount: Optional[Decimal] = None
    discount_amount: Optional[Decimal] = None
    delivery_fee: Optional[Decimal] = None
    coupon_code: Optional[str] = None
    status: str
    payment_status: str
    customer_can_cancel: bool
    created_at: datetime
    delivered_at: Optional[datetime] = None
    customer_can_request_return: bool = False
    has_payment_session: bool
    razorpay_payment_id: Optional[str] = None
    items: list[OrderItemResponse]
    refund: Optional[OrderRefundResponse] = None

    model_config = ConfigDict(from_attributes=True)


class OrderStatusUpdate(BaseModel):
    status: Literal[
        "processing",
        "shipped",
        "delivered",
        "cancelled"
    ]


class VendorOrderItemResponse(BaseModel):
    product_id: int
    product_name: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal
    units_sold: int
    delivered_quantity: int
    sales_revenue: Decimal


class VendorOrderResponse(BaseModel):
    order_id: int
    created_at: datetime
    status: str
    items: list[VendorOrderItemResponse]

class PaymentOrderResponse(BaseModel):
    order_id: int
    razorpay_order_id: str
    razorpay_key_id: str
    amount: int
    currency: str


class PaymentVerificationRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class PaymentVerificationResponse(BaseModel):
    order_id: int
    payment_status: str
    razorpay_payment_id: str
    message: str


class PaymentStatusResponse(BaseModel):
    order_id: int
    state: Literal[
        "not_initiated",
        "pending",
        "authorized",
        "failed",
        "captured",
        "unknown",
    ]
    payment_status: str


class ChatRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    message: StrictStr = Field(min_length=1, max_length=4000)
    session_id: UUID | None = None


class ChatHistoryEntry(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    role: Literal["user", "assistant"]
    content: StrictStr = Field(min_length=1, max_length=4000)


class GroundedChatRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    message: StrictStr = Field(min_length=1, max_length=4000)
    history: list[ChatHistoryEntry] = Field(max_length=20)


class ChatResponse(BaseModel):
    reply: str = Field(min_length=1, max_length=12000)
    session_id: UUID
    products: list[ProductResponse] = Field(default_factory=list, max_length=5)


class GroundedChatResponse(BaseModel):
    reply: str = Field(min_length=1, max_length=12000)
    sources_used: int = Field(ge=0, le=5)


class ChatMessageResponse(BaseModel):
    id: int
    role: Literal["user", "assistant"]
    content: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ChatHistoryResponse(BaseModel):
    session_id: UUID
    messages: list[ChatMessageResponse] = Field(max_length=100)
