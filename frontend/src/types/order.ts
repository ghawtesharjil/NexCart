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

export interface OrderResponse {
  id: number;
  user_id: number;
  shipping_address: string;
  total_amount: string;
  subtotal_amount: string;
  discount_amount: string;
  coupon_code: string | null;
  status: string;
  payment_status: string;
  customer_can_cancel: boolean;
  created_at: string;
  delivered_at: string | null;
  customer_can_request_return: boolean;
  items: OrderItemResponse[];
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
}

export interface VendorOrderResponse {
  order_id: number;
  created_at: string;
  status: string;
  items: VendorOrderItemResponse[];
}
