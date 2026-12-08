import type { ProductCatalogSort } from "@/types/product";

export const MAX_CATALOG_PRICE = 99_999_999.99;
export const CATALOG_PAGE_SIZE = 24;

export interface ProductCatalogUrlState {
  query: string;
  category: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sort: ProductCatalogSort;
  page: number;
}

type SearchParams = Record<string, string | string[] | undefined>;

const catalogSorts: ProductCatalogSort[] = [
  "catalog",
  "relevance",
  "price_asc",
  "price_desc",
  "name_asc",
];

function getSingleValue(
  params: SearchParams,
  key: string,
): string | undefined {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
}

function parsePrice(value: string | undefined): number | undefined {
  const normalized = value?.trim();
  if (!normalized) {
    return undefined;
  }
  const price = Number(normalized);
  return Number.isFinite(price) &&
    price >= 0 &&
    price <= MAX_CATALOG_PRICE
    ? price
    : undefined;
}

function isCatalogSort(value: string | undefined): value is ProductCatalogSort {
  return value !== undefined && catalogSorts.includes(value as ProductCatalogSort);
}

export function parseProductCatalogUrlState(
  params: SearchParams,
): ProductCatalogUrlState {
  const query = getSingleValue(params, "q")?.trim().slice(0, 150) ?? "";
  const rawCategory = getSingleValue(params, "category")?.trim() ?? "";
  const category = rawCategory.length <= 100 ? rawCategory : "";
  let minPrice = parsePrice(getSingleValue(params, "min_price"));
  let maxPrice = parsePrice(getSingleValue(params, "max_price"));

  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    minPrice = undefined;
    maxPrice = undefined;
  }

  const stockValue = getSingleValue(params, "in_stock");
  const inStock =
    stockValue === "true" ? true : stockValue === "false" ? false : undefined;
  const rawSort = getSingleValue(params, "sort");
  const sort = isCatalogSort(rawSort)
    ? rawSort
    : query
      ? "relevance"
      : "catalog";
  const rawPage = getSingleValue(params, "page");
  const page =
    rawPage && /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(Number(rawPage))
      ? Number(rawPage)
      : 1;

  return {
    query,
    category,
    minPrice,
    maxPrice,
    inStock,
    sort,
    page,
  };
}

export function buildProductCatalogHref(
  state: ProductCatalogUrlState,
  overrides: Partial<ProductCatalogUrlState> = {},
  options: { resetPage?: boolean } = {},
): string {
  const next = {
    ...state,
    ...overrides,
    page:
      options.resetPage === false
        ? (overrides.page ?? state.page)
        : (overrides.page ?? 1),
  };
  const params = new URLSearchParams();

  if (next.query) params.set("q", next.query);
  if (next.category) params.set("category", next.category);
  if (next.minPrice !== undefined) {
    params.set("min_price", String(next.minPrice));
  }
  if (next.maxPrice !== undefined) {
    params.set("max_price", String(next.maxPrice));
  }
  if (next.inStock !== undefined) {
    params.set("in_stock", String(next.inStock));
  }
  if (next.sort !== (next.query ? "relevance" : "catalog")) {
    params.set("sort", next.sort);
  }
  if (next.page > 1) {
    params.set("page", String(next.page));
  }

  const search = params.toString();
  return search ? `/products?${search}` : "/products";
}
