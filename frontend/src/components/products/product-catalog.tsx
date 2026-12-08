"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ProductGrid } from "@/components/products/product-grid";
import {
  getProductApiErrorMessage,
  getProducts,
} from "@/lib/api/products";
import type { ProductResponse } from "@/types/product";

const PAGE_SIZE = 12;

type CatalogState =
  | { status: "loading" }
  | { status: "loaded"; products: ProductResponse[] }
  | { status: "error"; message: string };

type SortOrder = "catalog" | "price-ascending" | "price-descending" | "name";

interface ProductCatalogProps {
  initialCategory?: string;
  initialQuery?: string;
}

function isSortOrder(value: string): value is SortOrder {
  return (
    value === "catalog" ||
    value === "price-ascending" ||
    value === "price-descending" ||
    value === "name"
  );
}

function filterProducts(
  products: ProductResponse[],
  query: string,
  category: string,
): ProductResponse[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const normalizedCategory = category.trim().toLocaleLowerCase();
  return products.filter((product) => {
    const matchesQuery =
      !normalizedQuery ||
      [product.name, product.category, product.description ?? ""]
        .join(" ")
        .toLocaleLowerCase()
        .includes(normalizedQuery);
    const matchesCategory =
      !normalizedCategory ||
      product.category.trim().toLocaleLowerCase() === normalizedCategory;
    return matchesQuery && matchesCategory;
  });
}

export function ProductCatalog({
  initialCategory = "",
  initialQuery = "",
}: ProductCatalogProps) {
  const [state, setState] = useState<CatalogState>({ status: "loading" });
  const [reloadVersion, setReloadVersion] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);
  const [sortOrder, setSortOrder] = useState<SortOrder>("catalog");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const controller = new AbortController();

    void getProducts(controller.signal)
      .then((products) => {
        setState({ status: "loaded", products });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [reloadVersion]);

  const categories = useMemo(() => {
    if (state.status !== "loaded") {
      return initialCategory ? [initialCategory] : [];
    }

    const productCategories = state.products
      .map((product) => product.category.trim())
      .filter(Boolean);
    return [...new Set([...productCategories, initialCategory].filter(Boolean))]
      .sort((left, right) => left.localeCompare(right));
  }, [initialCategory, state]);

  const visibleProducts = useMemo(() => {
    if (state.status !== "loaded") {
      return [];
    }

    const filtered = filterProducts(state.products, query, category);

    switch (sortOrder) {
      case "price-ascending":
        filtered.sort((left, right) => left.price - right.price);
        break;
      case "price-descending":
        filtered.sort((left, right) => right.price - left.price);
        break;
      case "name":
        filtered.sort((left, right) => left.name.localeCompare(right.name));
        break;
    }

    const effectivePage = Math.min(
      page,
      Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
    );
    const start = (effectivePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [category, page, query, sortOrder, state]);

  const filteredCount = useMemo(() => {
    if (state.status !== "loaded") {
      return 0;
    }

    return filterProducts(state.products, query, category).length;
  }, [category, query, state]);

  const pageCount = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);

  function clearFilters() {
    setQuery("");
    setCategory("");
    setSortOrder("catalog");
    setPage(1);
  }

  if (state.status === "loading") {
    return (
      <div
        aria-busy="true"
        className="flex min-h-64 items-center justify-center"
      >
        <LoadingIndicator label="Loading the product catalog..." />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="grid gap-5">
        <ErrorState
          title="Products could not be loaded"
          message={state.message}
        />
        <Button
          className="justify-self-start"
          onClick={() => {
            setState({ status: "loading" });
            setReloadVersion((version) => version + 1);
          }}
          variant="outline"
        >
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-7">
      <div className="grid gap-4 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.5fr)_minmax(12rem,0.5fr)] sm:items-end sm:p-5">
        <Input
          autoComplete="off"
          id="catalog-search"
          label="Search products"
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder="Name, category or description"
          type="search"
          value={query}
        />
        <div className="grid gap-2">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor="catalog-category"
          >
            Category
          </label>
          <select
            className="min-h-11 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus:border-brand focus:ring-4 focus:ring-brand/10"
            id="catalog-category"
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(1);
            }}
            value={category}
          >
            <option value="">All categories</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor="catalog-sort"
          >
            Sort by
          </label>
          <select
            className="min-h-11 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus:border-brand focus:ring-4 focus:ring-brand/10"
            id="catalog-sort"
            onChange={(event) => {
              if (isSortOrder(event.target.value)) {
                setSortOrder(event.target.value);
              }
              setPage(1);
            }}
            value={sortOrder}
          >
            <option value="catalog">Catalog order</option>
            <option value="price-ascending">Price: low to high</option>
            <option value="price-descending">Price: high to low</option>
            <option value="name">Name: A to Z</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted">
          {filteredCount === 0
            ? "No matching products"
            : `Showing ${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(
                currentPage * PAGE_SIZE,
                filteredCount,
              )} of ${filteredCount} products`}
        </p>
        {query || category || sortOrder !== "catalog" ? (
          <Button onClick={clearFilters} variant="ghost">
            Clear filters
          </Button>
        ) : null}
      </div>

      {visibleProducts.length === 0 ? (
        <EmptyState
          title={query || category ? "No matching products" : "No products available yet"}
          description={
            query || category
              ? "Try a different search or category."
              : "Products from approved NexCart sellers will appear here."
          }
        />
      ) : (
        <ProductGrid label="Product catalog" products={visibleProducts} />
      )}

      {filteredCount > PAGE_SIZE ? (
        <nav
          aria-label="Product catalog pages"
          className="flex items-center justify-center gap-3"
        >
          <Button
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
            variant="outline"
          >
            Previous
          </Button>
          <span aria-live="polite" className="min-w-24 text-center text-sm text-muted">
            Page {currentPage} of {pageCount}
          </span>
          <Button
            disabled={currentPage >= pageCount}
            onClick={() => setPage(currentPage + 1)}
            variant="outline"
          >
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
