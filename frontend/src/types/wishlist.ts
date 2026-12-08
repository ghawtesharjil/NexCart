import type { ProductResponse } from "@/types/product";

export interface WishlistSummary {
  id: number;
  name: string;
  is_default: boolean;
  item_count: number;
  product_ids: number[];
  created_at: string;
  updated_at: string;
}

export interface WishlistItem {
  product_id: number;
  created_at: string;
  product: ProductResponse | null;
  is_available: boolean;
}

export interface WishlistDetail extends WishlistSummary {
  items: WishlistItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface WishlistMergeResponse {
  wishlist: WishlistDetail;
  accepted_product_ids: number[];
  unavailable_product_ids: number[];
}
