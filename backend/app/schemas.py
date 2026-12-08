from datetime import datetime
from pydantic import EmailStr
from typing import Literal
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator
from typing import Optional
from decimal import Decimal

class ProductCreate(BaseModel):
    name: str
    description: Optional[str] = None
    price: float = Field(gt=0)
    stock: int = Field(default=0, ge=0)
    category: str


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    price: Optional[float] = Field(default=None, gt=0)
    stock: Optional[int] = Field(default=None, ge=0)
    category: Optional[str] = None

    
class ProductResponse(ProductCreate):
    id: int
    vendor_id: Optional[int] = None
    image_url: Optional[str] = None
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
    full_name: str
    email: EmailStr
    password: str = Field(min_length=8)
    role: Literal["customer", "vendor"] = "customer"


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


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"  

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


# -----------------------------
# Order Schemas
# -----------------------------

class OrderCreate(BaseModel):
    shipping_address: str = Field(min_length=10, max_length=1000)


class OrderItemResponse(BaseModel):
    id: int
    product_id: int
    product_name: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal

    model_config = ConfigDict(from_attributes=True)


class OrderRefundResponse(BaseModel):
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
    id: int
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
    status: str
    payment_status: str
    customer_can_cancel: bool
    created_at: datetime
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