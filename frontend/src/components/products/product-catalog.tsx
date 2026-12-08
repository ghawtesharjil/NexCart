"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import { ProductCatalogFilters, type StockFilter } from "@/components/products/product-catalog-filters";
import { ProductGrid } from "@/components/products/product-grid";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import {
  buildProductCatalogHref,
  CATALOG_PAGE_SIZE,
  MAX_CATALOG_PRICE,
  type ProductCatalogUrlState,
} from "@/lib/product-catalog-state";
import {
  getProductApiErrorMessage,
  getProductCatalog,
  getProductCategories,
} from "@/lib/api/products";
import { formatProductPrice } from "@/lib/format-product-price";
import type {
  ProductCatalogResponse,
  ProductCategoryResponse,
  ProductCatalogSort,
} from "@/types/product";

type CatalogState =
  | { status: "loading" }
  | {
      status: "loaded";
      response: ProductCatalogResponse;
      categories: ProductCategoryResponse[];
    }
  | { status: "error"; message: string };

type ActiveFilter =
  | { key: "category"; label: string }
  | { key: "minPrice"; label: string }
  | { key: "maxPrice"; label: string }
  | { key: "inStock"; label: string };

interface ProductCatalogProps {
  initialState: ProductCatalogUrlState;
}

function getPriceInputValue(value: string): number | undefined | null {
  if (!value.trim()) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) &&
    parsed >= 0 &&
    parsed <= MAX_CATALOG_PRICE
    ? parsed
    : null;
}

function getPriceRangeError(minimum: string, maximum: string): string | null {
  const min = getPriceInputValue(minimum);
  const max = getPriceInputValue(maximum);
  if (min === null || max === null) {
    return `Enter prices from 0 to ${formatProductPrice(MAX_CATALOG_PRICE)}.`;
  }
  if (min !== undefined && max !== undefined && min > max) {
    return "Minimum price cannot exceed maximum price.";
  }
  return null;
}

function isCatalogSort(value: string): value is ProductCatalogSort {
  return (
    value === "catalog" ||
    value === "relevance" ||
    value === "price_asc" ||
    value === "price_desc" ||
    value === "name_asc"
  );
}

function getActiveFilters(state: ProductCatalogUrlState): ActiveFilter[] {
  const filters: ActiveFilter[] = [];
  if (state.category) {
    filters.push({ key: "category", label: `Category: ${state.category}` });
  }
  if (state.minPrice !== undefined) {
    filters.push({
      key: "minPrice",
      label: `From ${formatProductPrice(state.minPrice)}`,
    });
  }
  if (state.maxPrice !== undefined) {
    filters.push({
      key: "maxPrice",
      label: `Up to ${formatProductPrice(state.maxPrice)}`,
    });
  }
  if (state.inStock !== undefined) {
    filters.push({
      key: "inStock",
      label: state.inStock ? "In stock" : "Out of stock",
    });
  }
  return filters;
}

function CatalogSkeleton() {
  return (
    <ul
      aria-label="Loading catalog results"
      aria-busy="true"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <li
          aria-hidden="true"
          className="overflow-hidden rounded-2xl border border-border bg-white"
          key={index}
        >
          <div className="aspect-[4/3] animate-pulse bg-soft" />
          <div className="grid gap-3 p-4">
            <div className="h-3 w-1/3 animate-pulse rounded bg-soft" />
            <div className="h-5 w-4/5 animate-pulse rounded bg-soft" />
            <div className="h-5 w-1/2 animate-pulse rounded bg-soft" />
            <div className="h-10 animate-pulse rounded-xl bg-soft" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ProductCatalog({ initialState }: ProductCatalogProps) {
  const router = useRouter();
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const [catalog, setCatalog] = useState<CatalogState>({ status: "loading" });
  const [reloadVersion, setReloadVersion] = useState(0);
  const [categoryDraft, setCategoryDraft] = useState(initialState.category);
  const [minPriceDraft, setMinPriceDraft] = useState(
    initialState.minPrice === undefined ? "" : String(initialState.minPrice),
  );
  const [maxPriceDraft, setMaxPriceDraft] = useState(
    initialState.maxPrice === undefined ? "" : String(initialState.maxPrice),
  );
  const [stockFilterDraft, setStockFilterDraft] = useState<StockFilter>(
    initialState.inStock === undefined
      ? "any"
      : initialState.inStock
        ? "in-stock"
        : "out-of-stock",
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getProductCatalog(
        {
          query: initialState.query,
          category: initialState.category,
          minPrice: initialState.minPrice,
          maxPrice: initialState.maxPrice,
          inStock: initialState.inStock,
          sort: initialState.sort,
          page: initialState.page,
          pageSize: CATALOG_PAGE_SIZE,
        },
        controller.signal,
      ),
      getProductCategories(controller.signal),
    ])
      .then(([response, categories]) => {
        if (!controller.signal.aborted) {
          setCatalog({ status: "loaded", response, categories });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setCatalog({
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [initialState, reloadVersion]);

  useEffect(() => {
    if (!mobileFiltersOpen) {
      return;
    }
    const filterTrigger = filterTriggerRef.current;
    drawerCloseRef.current?.focus();
    return () => filterTrigger?.focus();
  }, [mobileFiltersOpen]);

  const priceRangeError = getPriceRangeError(
    minPriceDraft,
    maxPriceDraft,
  );
  const activeFilters = getActiveFilters(initialState);
  const categories =
    catalog.status === "loaded" ? catalog.categories : [];
  const filterCategories =
    initialState.category &&
    !categories.some(
      (item) =>
        item.name.toLocaleLowerCase() ===
        initialState.category.toLocaleLowerCase(),
    )
      ? [...categories, { name: initialState.category, count: 0 }]
      : categories;
  const response =
    catalog.status === "loaded" ? catalog.response : undefined;

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (priceRangeError) {
      return;
    }

    const minimum = getPriceInputValue(minPriceDraft);
    const maximum = getPriceInputValue(maxPriceDraft);
    const inStock =
      stockFilterDraft === "any"
        ? undefined
        : stockFilterDraft === "in-stock";
    router.push(
      buildProductCatalogHref(initialState, {
        category: categoryDraft,
        minPrice: minimum ?? undefined,
        maxPrice: maximum ?? undefined,
        inStock,
      }),
    );
    setMobileFiltersOpen(false);
  }

  function clearAllFilters() {
    router.push(
      buildProductCatalogHref(initialState, {
        category: "",
        minPrice: undefined,
        maxPrice: undefined,
        inStock: undefined,
      }),
    );
    setCategoryDraft("");
    setMinPriceDraft("");
    setMaxPriceDraft("");
    setStockFilterDraft("any");
    setMobileFiltersOpen(false);
  }

  function removeFilter(key: ActiveFilter["key"]) {
    const changes: Partial<ProductCatalogUrlState> = {};
    if (key === "category") changes.category = "";
    if (key === "minPrice") changes.minPrice = undefined;
    if (key === "maxPrice") changes.maxPrice = undefined;
    if (key === "inStock") changes.inStock = undefined;
    router.push(buildProductCatalogHref(initialState, changes));
  }

  function handleSortChange(value: string) {
    if (isCatalogSort(value)) {
      router.push(buildProductCatalogHref(initialState, { sort: value }));
    }
  }

  function handlePageChange(page: number) {
    if (!response) {
      return;
    }
    router.push(
      buildProductCatalogHref(
        { ...initialState, page: response.page },
        { page },
        { resetPage: false },
      ),
    );
  }

  function handleDrawerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setMobileFiltersOpen(false);
      return;
    }
    if (event.key !== "Tab") {
      return;
    }

    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select:not([disabled])',
      ),
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function renderFilters() {
    return (
      <form className="grid gap-6" onSubmit={applyFilters}>
        <ProductCatalogFilters
          categories={filterCategories}
          category={categoryDraft}
          maxPrice={maxPriceDraft}
          minPrice={minPriceDraft}
          onCategoryChange={setCategoryDraft}
          onMaxPriceChange={setMaxPriceDraft}
          onMinPriceChange={setMinPriceDraft}
          onStockFilterChange={setStockFilterDraft}
          priceError={priceRangeError}
          stockFilter={stockFilterDraft}
        />
        <Button className="w-full" type="submit">
          Apply filters
        </Button>
        {activeFilters.length > 0 ? (
          <Button
            className="w-full"
            onClick={clearAllFilters}
            type="button"
            variant="ghost"
          >
            Clear all filters
          </Button>
        ) : null}
      </form>
    );
  }

  const pageTitle = initialState.category
    ? initialState.category
    : initialState.query
      ? "Search results"
      : "Shop products";

  return (
    <div className="grid gap-6">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <li>
            <Link className="hover:text-brand" href="/">
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            {initialState.category ? (
              <Link className="hover:text-brand" href="/products">
                Products
              </Link>
            ) : (
              <span aria-current="page">Products</span>
            )}
          </li>
          {initialState.category ? (
            <>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="font-medium text-foreground">
                {initialState.category}
              </li>
            </>
          ) : null}
        </ol>
      </nav>

      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.15em] text-brand">
          {initialState.category ? "Browse a category" : "NexCart catalog"}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {pageTitle}
        </h1>
        {initialState.query ? (
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
            Results for <strong className="text-foreground">“{initialState.query}”</strong>
            <Button
              className="min-h-8 px-2 py-1 text-xs"
              onClick={() =>
                router.push(
                  buildProductCatalogHref(initialState, { query: "" }),
                )
              }
              variant="ghost"
            >
              Clear search
            </Button>
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted">
            Search product names, categories and descriptions. Filter by price
            or current stock availability.
          </p>
        )}
        <Link
          className="mt-3 inline-flex text-sm font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          href="/wishlist"
        >
          View saved items
        </Link>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside
          aria-label="Product filters"
          className="hidden rounded-2xl border border-border bg-white p-5 lg:block"
        >
          <h2 className="mb-5 text-lg font-semibold text-foreground">
            Filter products
          </h2>
          {renderFilters()}
        </aside>

        <section aria-label="Catalog results" className="min-w-0">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button
                className="lg:hidden"
                onClick={() => setMobileFiltersOpen(true)}
                ref={filterTriggerRef}
                variant="outline"
              >
                Filters{activeFilters.length > 0 ? ` (${activeFilters.length})` : ""}
              </Button>
              <div className="grid gap-1">
                <label className="text-xs font-medium text-muted" htmlFor="catalog-sort">
                  Sort by
                </label>
                <select
                  className="min-h-10 rounded-xl border border-border bg-white px-3 text-sm text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                  id="catalog-sort"
                  onChange={(event) => handleSortChange(event.target.value)}
                  value={initialState.sort}
                >
                  <option value="relevance">Relevance</option>
                  <option value="catalog">Catalog order</option>
                  <option value="price_asc">Price: low to high</option>
                  <option value="price_desc">Price: high to low</option>
                  <option value="name_asc">Name: A to Z</option>
                </select>
              </div>
            </div>
            {response ? (
              <p aria-live="polite" className="text-sm text-muted" role="status">
                {response.total === 0
                  ? "0 products"
                  : `Showing ${
                      (response.page - 1) * response.page_size + 1
                    }–${Math.min(
                      response.page * response.page_size,
                      response.total,
                    )} of ${response.total} products`}
              </p>
            ) : null}
          </div>

          {activeFilters.length > 0 ? (
            <div className="mb-5 flex flex-wrap items-center gap-2">
              {activeFilters.map((filter) => (
                <span
                  className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-white px-3 text-xs font-medium text-foreground"
                  key={filter.key}
                >
                  {filter.label}
                  <button
                    aria-label={`Remove ${filter.label} filter`}
                    className="rounded-full text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    onClick={() => removeFilter(filter.key)}
                    type="button"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </span>
              ))}
              <Button onClick={clearAllFilters} variant="ghost">
                Clear all
              </Button>
            </div>
          ) : null}

          {catalog.status === "loading" ? (
            <CatalogSkeleton />
          ) : catalog.status === "error" ? (
            <div className="grid gap-4">
              <ErrorState
                title="Products could not be loaded"
                message={catalog.message}
              />
              <Button
                className="justify-self-start"
                onClick={() => {
                  setCatalog({ status: "loading" });
                  setReloadVersion((version) => version + 1);
                }}
                variant="outline"
              >
                Retry
              </Button>
            </div>
          ) : response && response.items.length > 0 ? (
            <ProductGrid label="Catalog products" products={response.items} />
          ) : (
            <EmptyState
              title={
                initialState.query || activeFilters.length > 0
                  ? "No products match these criteria"
                  : "No products available yet"
              }
              description={
                initialState.query || activeFilters.length > 0
                  ? "Try changing or clearing a filter, or use a different search."
                  : "Products from active, approved NexCart sellers will appear here."
              }
            />
          )}

          {response && response.total_pages > 1 ? (
            <nav
              aria-label="Catalog pages"
              className="mt-8 flex items-center justify-center gap-3"
            >
              <Button
                disabled={response.page <= 1}
                onClick={() => handlePageChange(response.page - 1)}
                variant="outline"
              >
                Previous
              </Button>
              <span aria-live="polite" className="min-w-28 text-center text-sm text-muted">
                Page {response.page} of {response.total_pages}
              </span>
              <Button
                disabled={response.page >= response.total_pages}
                onClick={() => handlePageChange(response.page + 1)}
                variant="outline"
              >
                Next
              </Button>
            </nav>
          ) : null}
        </section>
      </div>

      {mobileFiltersOpen ? (
        <div
          aria-labelledby="mobile-filters-heading"
          aria-modal="true"
          className="fixed inset-0 z-50 lg:hidden"
          onKeyDown={handleDrawerKeyDown}
          role="dialog"
        >
          <button
            aria-label="Close filters"
            className="absolute inset-0 cursor-default border-0 bg-foreground/40 p-0"
            onClick={() => setMobileFiltersOpen(false)}
            tabIndex={-1}
            type="button"
          />
          <div className="absolute inset-y-0 left-0 flex w-[min(90vw,22rem)] flex-col overflow-y-auto bg-white p-5 shadow-2xl">
            <div className="mb-6 flex items-center justify-between gap-4">
              <h2
                className="text-lg font-semibold text-foreground"
                id="mobile-filters-heading"
              >
                Filter products
              </h2>
              <Button
                aria-label="Close filters"
                className="h-10 w-10 px-0"
                onClick={() => setMobileFiltersOpen(false)}
                ref={drawerCloseRef}
                variant="outline"
              >
                <span aria-hidden="true">×</span>
              </Button>
            </div>
            {renderFilters()}
          </div>
        </div>
      ) : null}
    </div>
  );
}
