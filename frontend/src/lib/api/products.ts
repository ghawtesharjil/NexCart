import { ApiError, apiClient } from "@/lib/api/client";
import { PRODUCT_ENDPOINTS } from "@/lib/api/endpoints";
import type {
  ProductCatalogParams,
  ProductCatalogResponse,
  ProductCategoryResponse,
  ProductCreate,
  ProductDeleteResponse,
  ProductImageOperationResponse,
  ProductResponse,
  ProductUpdate,
} from "@/types/product";

const MAX_CATALOG_PRICE = 99_999_999.99;
const PRODUCT_RETRY_DELAYS_MS = [300, 900] as const;

function isFetchFailure(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof Error &&
      /^(?:fetch failed|failed to fetch|fetch request failed)$/i.test(
        error.message.trim(),
      ))
  );
}

function isTransientProductRequestError(error: unknown): boolean {
  return (
    isFetchFailure(error) ||
    (error instanceof ApiError && (error.status === 429 || error.status >= 500))
  );
}

function waitForRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The request was aborted.", "AbortError"));
      return;
    }

    const cleanup = () => signal?.removeEventListener("abort", abort);
    const timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, delayMs);
    const abort = () => {
      clearTimeout(timeout);
      cleanup();
      reject(new DOMException("The request was aborted.", "AbortError"));
    };

    signal?.addEventListener("abort", abort, { once: true });
  });
}

function isSafeIntegerAtLeast(value: unknown, minimum: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum;
}

function isValidProductPrice(value: unknown): value is number | string {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0;
  }
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value.trim())) {
    return false;
  }
  const price = Number(value);
  return Number.isFinite(price) && price > 0;
}

function isProductResponse(value: unknown): value is ProductResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const product = value as Record<string, unknown>;
  return (
    isSafeIntegerAtLeast(product.id, 1) &&
    typeof product.name === "string" &&
    (product.description === undefined ||
      product.description === null ||
      typeof product.description === "string") &&
    isValidProductPrice(product.price) &&
    isSafeIntegerAtLeast(product.stock, 0) &&
    typeof product.category === "string" &&
    (typeof product.vendor_id === "number" || product.vendor_id === null) &&
    (product.image_url === undefined ||
      typeof product.image_url === "string" ||
      product.image_url === null)
  );
}

function isProductResponseArray(value: unknown): value is ProductResponse[] {
  return Array.isArray(value) && value.every(isProductResponse);
}

function isProductCategoryResponse(
  value: unknown,
): value is ProductCategoryResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const category = value as Record<string, unknown>;
  return (
    typeof category.name === "string" &&
    isSafeIntegerAtLeast(category.count, 0)
  );
}

function requireProduct(
  product: ProductResponse | undefined,
): ProductResponse {
  if (!isProductResponse(product)) {
    throw new Error("The product service did not return a product.");
  }

  return product;
}

function requireProductCatalog(value: unknown): ProductCatalogResponse {
  if (typeof value !== "object" || value === null) {
    throw new Error("The product service returned an invalid catalog response.");
  }

  const response = value as Record<string, unknown>;
  const items = response.items;
  const total = response.total;
  const page = response.page;
  const pageSize = response.page_size;
  const totalPages = response.total_pages;
  if (
    !isProductResponseArray(items) ||
    !isSafeIntegerAtLeast(total, 0) ||
    !isSafeIntegerAtLeast(page, 1) ||
    !isSafeIntegerAtLeast(pageSize, 1) ||
    pageSize > 100 ||
    !isSafeIntegerAtLeast(totalPages, 1)
  ) {
    throw new Error("The product service returned an invalid catalog response.");
  }

  return {
    items,
    total,
    page,
    page_size: pageSize,
    total_pages: totalPages,
  };
}

function validateCatalogParams(params: ProductCatalogParams): void {
  if (params.query && params.query.length > 150) {
    throw new RangeError("Search text must be 150 characters or fewer.");
  }
  if (params.category && params.category.length > 100) {
    throw new RangeError("Category must be 100 characters or fewer.");
  }
  for (const [label, price] of [
    ["Minimum price", params.minPrice],
    ["Maximum price", params.maxPrice],
  ] as const) {
    if (
      price !== undefined &&
      (!Number.isFinite(price) || price < 0 || price > MAX_CATALOG_PRICE)
    ) {
      throw new RangeError(`${label} must be a valid supported price.`);
    }
  }
  if (
    params.minPrice !== undefined &&
    params.maxPrice !== undefined &&
    params.minPrice > params.maxPrice
  ) {
    throw new RangeError("Minimum price cannot exceed maximum price.");
  }
  if (
    params.page !== undefined &&
    (!Number.isSafeInteger(params.page) || params.page < 1)
  ) {
    throw new RangeError("Page must be a positive integer.");
  }
  if (
    params.pageSize !== undefined &&
    (!Number.isSafeInteger(params.pageSize) ||
      params.pageSize < 1 ||
      params.pageSize > 100)
  ) {
    throw new RangeError("Page size must be between 1 and 100.");
  }
  if (
    params.productIds &&
    (params.productIds.length > 500 ||
      params.productIds.some(
        (id) => !Number.isSafeInteger(id) || id < 1,
      ))
  ) {
    throw new RangeError("Product IDs must contain at most 500 positive integers.");
  }
}

function buildProductCatalogPath(params: ProductCatalogParams): string {
  validateCatalogParams(params);
  const search = new URLSearchParams();
  const query = params.query?.trim();
  const category = params.category?.trim();

  if (query) {
    search.set("q", query);
  }
  if (category) {
    search.set("category", category);
  }
  if (params.minPrice !== undefined) {
    search.set("min_price", String(params.minPrice));
  }
  if (params.maxPrice !== undefined) {
    search.set("max_price", String(params.maxPrice));
  }
  if (params.inStock !== undefined) {
    search.set("in_stock", String(params.inStock));
  }
  search.set("sort", params.sort ?? "relevance");
  search.set("page", String(params.page ?? 1));
  search.set("page_size", String(params.pageSize ?? 24));
  for (const productId of params.productIds ?? []) {
    search.append("product_id", String(productId));
  }

  return `${PRODUCT_ENDPOINTS.catalog}?${search.toString()}`;
}

export async function getProducts(
  signal?: AbortSignal,
): Promise<ProductResponse[]> {
  const products = await apiClient.get<ProductResponse[]>(
    PRODUCT_ENDPOINTS.list,
    { signal },
  );

  if (!isProductResponseArray(products)) {
    throw new Error("The product service did not return a product list.");
  }

  return products;
}

export async function getProductCatalog(
  params: ProductCatalogParams = {},
  signal?: AbortSignal,
): Promise<ProductCatalogResponse> {
  return requireProductCatalog(
    await apiClient.get<unknown>(buildProductCatalogPath(params), { signal }),
  );
}

export async function getProductCategories(
  signal?: AbortSignal,
): Promise<ProductCategoryResponse[]> {
  const categories = await apiClient.get<unknown[]>(
    PRODUCT_ENDPOINTS.categories,
    { signal },
  );
  if (!Array.isArray(categories) || !categories.every(isProductCategoryResponse)) {
    throw new Error("The product service returned invalid categories.");
  }
  return categories;
}

export async function getProductsByIds(
  productIds: readonly number[],
  signal?: AbortSignal,
): Promise<ProductResponse[]> {
  const uniqueIds = [...new Set(productIds)];
  if (uniqueIds.length === 0) {
    return [];
  }

  validateCatalogParams({ productIds: uniqueIds });
  const firstPage = await getProductCatalog(
    {
      productIds: uniqueIds,
      page: 1,
      pageSize: 100,
      sort: "catalog",
    },
    signal,
  );
  const remainingPages = await Promise.all(
    Array.from({ length: firstPage.total_pages - 1 }, (_, index) =>
      getProductCatalog(
        {
          productIds: uniqueIds,
          page: index + 2,
          pageSize: 100,
          sort: "catalog",
        },
        signal,
      ),
    ),
  );
  const productsById = new Map(
    [firstPage, ...remainingPages].flatMap((page) =>
      page.items.map((product) => [product.id, product] as const),
    ),
  );

  return uniqueIds
    .map((productId) => productsById.get(productId))
    .filter((product): product is ProductResponse => product !== undefined);
}

export async function getMyProducts(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<ProductResponse[]> {
  const products = await apiClient.get<ProductResponse[]>(
    PRODUCT_ENDPOINTS.mine,
    { sessionActive, signal },
  );

  if (!Array.isArray(products)) {
    throw new Error("The product service did not return a product list.");
  }

  return products;
}

export async function createProduct(
  sessionActive: boolean,
  product: ProductCreate,
): Promise<ProductResponse> {
  return requireProduct(
    await apiClient.post<ProductResponse>(
      PRODUCT_ENDPOINTS.create,
      product,
      { sessionActive },
    ),
  );
}

export async function updateProduct(
  sessionActive: boolean,
  productId: number,
  product: ProductUpdate,
): Promise<ProductResponse> {
  if (!Number.isSafeInteger(productId) || productId < 1) {
    throw new RangeError("Product ID must be a positive integer.");
  }

  return requireProduct(
    await apiClient.put<ProductResponse>(
      PRODUCT_ENDPOINTS.byId(productId),
      product,
      { sessionActive },
    ),
  );
}

export async function deleteProduct(
  sessionActive: boolean,
  productId: number,
): Promise<ProductDeleteResponse> {
  if (!Number.isSafeInteger(productId) || productId < 1) {
    throw new RangeError("Product ID must be a positive integer.");
  }

  const result = await apiClient.delete<ProductDeleteResponse>(
    PRODUCT_ENDPOINTS.byId(productId),
    { sessionActive },
  );

  if (
    result &&
    typeof result === "object" &&
    typeof result.message === "string"
  ) {
    return result;
  }

  return { message: "Product deleted successfully" };
}

function requireImageOperation(
  result: ProductImageOperationResponse | undefined,
): ProductImageOperationResponse {
  if (!result || typeof result !== "object" || !result.product) {
    throw new Error("The product service did not return an image result.");
  }

  return result;
}

export async function uploadProductImage(
  sessionActive: boolean,
  productId: number,
  file: File,
  onUploadProgress?: (percentage: number) => void,
): Promise<ProductImageOperationResponse> {
  if (!Number.isSafeInteger(productId) || productId < 1) {
    throw new RangeError("Product ID must be a positive integer.");
  }

  const formData = new FormData();
  formData.append("file", file, "product-image");
  return requireImageOperation(
    await apiClient.postForm<ProductImageOperationResponse>(
      PRODUCT_ENDPOINTS.image(productId),
      formData,
      { sessionActive, onUploadProgress },
    ),
  );
}

export async function removeProductImage(
  sessionActive: boolean,
  productId: number,
): Promise<ProductImageOperationResponse> {
  if (!Number.isSafeInteger(productId) || productId < 1) {
    throw new RangeError("Product ID must be a positive integer.");
  }

  return requireImageOperation(
    await apiClient.delete<ProductImageOperationResponse>(
      PRODUCT_ENDPOINTS.image(productId),
      { sessionActive },
    ),
  );
}

export async function getProductById(
  productId: number,
  signal?: AbortSignal,
): Promise<ProductResponse> {
  if (!Number.isSafeInteger(productId) || productId < 1) {
    throw new RangeError("Product ID must be a positive integer.");
  }

  for (let attempt = 0; ; attempt += 1) {
    try {
      return requireProduct(
        await apiClient.get<ProductResponse>(PRODUCT_ENDPOINTS.byId(productId), {
          signal,
        }),
      );
    } catch (error: unknown) {
      const retryDelay = PRODUCT_RETRY_DELAYS_MS[attempt];
      if (retryDelay === undefined || !isTransientProductRequestError(error)) {
        throw error;
      }

      await waitForRetry(retryDelay, signal);
    }
  }
}

export function getProductApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      error.status === 503 &&
      typeof error.detail === "string" &&
      error.detail.startsWith("Cloudinary configuration is missing:")
    ) {
      return error.detail;
    }

    if (error.status >= 500) {
      return "The product service is temporarily unavailable. Please try again shortly.";
    }

    if (typeof error.detail === "string") {
      return error.detail;
    }
  }

  if (isFetchFailure(error)) {
    return "Could not reach the product service. Check your connection and try again.";
  }

  if (
    error instanceof Error &&
    error.message.includes("NEXT_PUBLIC_API_BASE_URL")
  ) {
    return "The backend address is not configured. Set NEXT_PUBLIC_API_BASE_URL in frontend/.env.local and restart the frontend.";
  }

  return error instanceof Error
    ? error.message
    : "Unable to load products. Please try again.";
}
