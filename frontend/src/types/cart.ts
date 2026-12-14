export interface CartItemAdd {
  product_id: number;
  quantity?: number;
}

export interface CartItemUpdate {
  quantity: number;
}

export interface CartItemResponse {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: string;
  line_total: string;
}

export interface CartResponse {
  id: number;
  user_id: number;
  items: CartItemResponse[];
  total_amount: string;
  delivery_fee: string;
  estimated_total_amount: string;
}
