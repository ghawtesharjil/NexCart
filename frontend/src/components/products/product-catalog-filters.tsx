"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { MAX_CATALOG_PRICE } from "@/lib/product-catalog-state";
import type { ProductCategoryResponse } from "@/types/product";

export type StockFilter = "any" | "in-stock" | "out-of-stock";

interface ProductCatalogFiltersProps {
  categories: ProductCategoryResponse[];
  category: string;
  minPrice: string;
  maxPrice: string;
  stockFilter: StockFilter;
  priceError: string | null;
  onCategoryChange: (value: string) => void;
  onMinPriceChange: (value: string) => void;
  onMaxPriceChange: (value: string) => void;
  onStockFilterChange: (value: StockFilter) => void;
}

export function ProductCatalogFilters({
  categories,
  category,
  minPrice,
  maxPrice,
  stockFilter,
  priceError,
  onCategoryChange,
  onMinPriceChange,
  onMaxPriceChange,
  onStockFilterChange,
}: ProductCatalogFiltersProps) {
  const categoryId = useId();
  const stockId = useId();

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="grid min-w-0 gap-2">
        <label
          className="text-sm font-medium text-foreground"
          htmlFor={categoryId}
        >
          Category
        </label>
        <select
          className="block min-h-11 w-full min-w-0 max-w-full truncate rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
          id={categoryId}
          onChange={(event) => onCategoryChange(event.target.value)}
          value={category}
        >
          <option value="">All categories</option>
          {categories.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name} ({item.count})
            </option>
          ))}
        </select>
      </div>

      <fieldset className="grid min-w-0 gap-3">
        <legend className="text-sm font-medium text-foreground">
          Price range (INR)
        </legend>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <Input
            id={`${categoryId}-minimum`}
            className="min-w-0"
            label="Minimum"
            max={MAX_CATALOG_PRICE}
            min="0"
            onChange={(event) => onMinPriceChange(event.target.value)}
            placeholder="No minimum"
            step="0.01"
            type="number"
            value={minPrice}
          />
          <Input
            id={`${categoryId}-maximum`}
            className="min-w-0"
            label="Maximum"
            max={MAX_CATALOG_PRICE}
            min="0"
            onChange={(event) => onMaxPriceChange(event.target.value)}
            placeholder="No maximum"
            step="0.01"
            type="number"
            value={maxPrice}
          />
        </div>
        {priceError ? (
          <p className="text-sm text-red-700" role="alert">
            {priceError}
          </p>
        ) : null}
      </fieldset>

      <div className="grid min-w-0 gap-2">
        <label className="text-sm font-medium text-foreground" htmlFor={stockId}>
          Availability
        </label>
        <select
          className="block min-h-11 w-full min-w-0 max-w-full truncate rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
          id={stockId}
          onChange={(event) => {
            const value = event.target.value;
            onStockFilterChange(
              value === "in-stock" || value === "out-of-stock"
                ? value
                : "any",
            );
          }}
          value={stockFilter}
        >
          <option value="any">Any availability</option>
          <option value="in-stock">In stock</option>
          <option value="out-of-stock">Out of stock</option>
        </select>
      </div>
    </div>
  );
}
