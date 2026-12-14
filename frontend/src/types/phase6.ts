export interface ProductReview {
  id: number;
  product_id: number;
  rating: number;
  body: string;
  verified_purchase: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductReviewList {
  items: ProductReview[];
  average_rating: string | null;
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface Coupon {
  id: number;
  code: string;
  discount_type: "fixed" | "percentage";
  discount_value: string;
  minimum_subtotal: string;
  starts_at: string;
  expires_at: string | null;
  max_redemptions: number | null;
  per_customer_limit: number;
  is_active: boolean;
  redemption_count: number;
  reservation_count: number;
  created_at: string;
  updated_at: string;
}

export interface CouponInput {
  code: string;
  discount_type: "fixed" | "percentage";
  discount_value: string;
  minimum_subtotal: string;
  starts_at: string;
  expires_at: string | null;
  max_redemptions: number | null;
  per_customer_limit: number;
  is_active: boolean;
}

export interface CouponValidation {
  code: string;
  subtotal_amount: string;
  discount_amount: string;
  delivery_fee: string;
  total_amount: string;
}

export interface ReturnRequest {
  id: number;
  order_id: number;
  status:
    | "pending"
    | "refund_pending"
    | "refunded"
    | "refund_failed"
    | "rejected";
  reason: string;
  details: string;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
  payment_refund: {
    amount: number;
    currency: string;
    status: "pending" | "processed" | "failed" | "unknown";
    created_at: string;
    processed_at: string | null;
  } | null;
}

export interface OrderTrackingEvent {
  id: number;
  previous_status: string | null;
  new_status: string;
  created_at: string;
}

export interface OrderTracking {
  order_id: number;
  current_status: string;
  delivered_at: string | null;
  events: OrderTrackingEvent[];
}

export interface CustomerNotification {
  id: number;
  category: "order" | "return" | "refund";
  title: string;
  body: string;
  order_id: number | null;
  created_at: string;
  read_at: string | null;
}

export interface NotificationList {
  items: CustomerNotification[];
  unread_count: number;
  next_cursor: number | null;
}

export interface CustomerRefund {
  payment_id: string;
  razorpay_refund_id: string | null;
  amount: number;
  captured_amount: number;
  currency: string;
  status: "pending" | "processed" | "failed" | "unknown";
  created_at: string;
  updated_at: string;
  processed_at: string | null;
}
