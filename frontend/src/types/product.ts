export interface ProductCreate {
  name: string;
  description?: string | null;
  price: number;
  stock?: number;
  category: string;
}

export interface ProductUpdate {
  name?: string;
  description?: string | null;
  price?: number;
  stock?: number;
  category?: string;
}

export interface ProductResponse extends Omit<ProductCreate, "price"> {
  price: number | string;
  id: number;
  vendor_id: number | null;
  stock: number;
  image_url?: string | null;
}

export type ProductCatalogSort =
  | "catalog"
  | "relevance"
  | "price_asc"
  | "price_desc"
  | "name_asc";

export interface ProductCatalogParams {
  query?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sort?: ProductCatalogSort;
  page?: number;
  pageSize?: number;
  productIds?: readonly number[];
}

export interface ProductCatalogResponse {
  items: ProductResponse[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface ProductCategoryResponse {
  name: string;
  count: number;
}

export interface ProductImageOperationResponse {
  product: ProductResponse;
  cleanup_warning: string | null;
}

export interface ProductDeleteResponse {
  message: string;
  cleanup_warning?: string | null;
}
