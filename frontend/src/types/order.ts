export type OrderStatus =
  | "pending"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export interface OrderCreate {
  shipping_address: string;
  coupon_code?: string | null;
}

export interface OrderItemResponse {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: string;
  line_total: string;
}

export interface OrderRefundResponse {
  id: number;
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

export interface OrderResponse {
  id: number;
  user_id: number;
  shipping_address: string;
  total_amount: string;
  subtotal_amount: string | null;
  discount_amount: string | null;
  delivery_fee: string | null;
  coupon_code: string | null;
  status: string;
  payment_status: string;
  customer_can_cancel: boolean;
  has_payment_session: boolean;
  razorpay_payment_id: string | null;
  created_at: string;
  delivered_at: string | null;
  customer_can_request_return: boolean;
  items: OrderItemResponse[];
  refund: OrderRefundResponse | null;
}

export interface OrderStatusUpdate {
  status: "processing" | "shipped" | "delivered" | "cancelled";
}

export interface VendorOrderItemResponse {
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: string;
  line_total: string;
  units_sold: number;
  delivered_quantity: number;
  sales_revenue: string;
}

export interface VendorOrderResponse {
  order_id: number;
  created_at: string;
  status: string;
  items: VendorOrderItemResponse[];
}
