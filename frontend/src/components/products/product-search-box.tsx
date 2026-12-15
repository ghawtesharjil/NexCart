"use client";

import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  getProductApiErrorMessage,
  getProductCatalog,
} from "@/lib/api/products";
import { formatProductPrice } from "@/lib/format-product-price";
import type { ProductResponse } from "@/types/product";

type SuggestionState =
  | { status: "idle" | "loading" }
  | { status: "loaded"; products: ProductResponse[] }
  | { status: "error"; message: string };

interface ProductSearchBoxProps {
  className?: string;
  variant?: "header" | "home";
}

export function ProductSearchBox({
  className = "",
  variant = "header",
}: ProductSearchBoxProps) {
  const router = useRouter();
  const inputId = useId();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SuggestionState>({
    status: "idle",
  });
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const normalizedQuery = query.trim();
  const suggestedProducts =
    suggestions.status === "loaded" ? suggestions.products : [];

  useEffect(() => {
    if (
      !isOpen ||
      normalizedQuery.length < 2 ||
      suggestions.status !== "loading"
    ) {
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      void getProductCatalog(
        {
          query: normalizedQuery,
          page: 1,
          pageSize: 5,
          sort: "relevance",
        },
        controller.signal,
      )
        .then((response) => {
          if (!controller.signal.aborted) {
            setSuggestions({
              status: "loaded",
              products: response.items,
            });
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setSuggestions({
              status: "error",
              message: getProductApiErrorMessage(error),
            });
          }
        });
    }, 250);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isOpen, normalizedQuery, suggestions.status]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = normalizedQuery;
    setIsOpen(false);
    setActiveIndex(-1);
    router.push(
      search ? `/products?q=${encodeURIComponent(search)}` : "/products",
    );
  }

  function selectSuggestion(product: ProductResponse) {
    setIsOpen(false);
    setActiveIndex(-1);
    router.push(`/products/${product.id}`);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "ArrowDown" && suggestedProducts.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) =>
        index >= suggestedProducts.length - 1 ? 0 : index + 1,
      );
      return;
    }

    if (event.key === "ArrowUp" && suggestedProducts.length > 0) {
      event.preventDefault();
      setActiveIndex((index) =>
        index <= 0 ? suggestedProducts.length - 1 : index - 1,
      );
      return;
    }

    if (
      event.key === "Enter" &&
      isOpen &&
      activeIndex >= 0 &&
      suggestedProducts[activeIndex]
    ) {
      event.preventDefault();
      selectSuggestion(suggestedProducts[activeIndex]);
    }
  }

  function handleBlur(event: React.FocusEvent<HTMLFormElement>) {
    if (
      !(event.relatedTarget instanceof Node) ||
      !event.currentTarget.contains(event.relatedTarget)
    ) {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }

  const statusMessage =
    suggestions.status === "loading"
      ? "Loading product suggestions."
      : suggestions.status === "error"
        ? `Suggestions are unavailable. ${suggestions.message} Press Enter to search.`
        : suggestions.status === "loaded" && suggestedProducts.length === 0
          ? "No suggestions found. Press Enter to search the catalog."
          : suggestions.status === "loaded"
            ? `${suggestedProducts.length} product suggestions available.`
            : "";

  return (
    <form
      action="/products"
      className={`relative ${className}`}
      method="get"
      onBlur={handleBlur}
      onSubmit={submitSearch}
      role="search"
    >
      <label className="sr-only" htmlFor={inputId}>
        Search products by name, category, or description
      </label>
      <div
        className={`flex min-w-0 items-center gap-2 p-1.5 transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10 ${
          variant === "header"
            ? "rounded-full border border-border/75 bg-surface-raised shadow-[0_6px_20px_-16px_rgba(25,38,30,0.45)]"
            : "rounded-2xl border border-border bg-surface-raised shadow-[0_10px_30px_-20px_rgba(25,38,30,0.3)]"
        }`}
      >
        <input
          aria-activedescendant={
            isOpen && activeIndex >= 0
              ? `${listId}-option-${activeIndex}`
              : undefined
          }
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={isOpen && normalizedQuery.length >= 2}
          autoComplete="off"
          className="product-search-input min-h-10 min-w-0 flex-1 border-0 bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted/70"
          id={inputId}
          name="q"
          onChange={(event) => {
            const nextQuery = event.target.value;
            setQuery(nextQuery);
            setIsOpen(true);
            setActiveIndex(-1);
            setSuggestions(
              nextQuery.trim().length >= 2
                ? { status: "loading" }
                : { status: "idle" },
            );
          }}
          onFocus={() => {
            if (normalizedQuery.length >= 2) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            variant === "home"
              ? "What are you looking for?"
              : "Search products"
          }
          role="combobox"
          value={query}
        />
        <Button
          aria-label="Search the catalog"
          className={
            variant === "home"
              ? "min-h-11 shrink-0 px-5"
              : "min-h-10 shrink-0 rounded-full px-3"
          }
          variant={variant === "home" ? "primary" : "ghost"}
          type="submit"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="2"
            viewBox="0 0 24 24"
          >
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 4.5 4.5" />
          </svg>
          <span className={variant === "home" ? "" : "hidden sm:inline"}>
            Search
          </span>
        </Button>
      </div>

      {isOpen && normalizedQuery.length >= 2 ? (
        <div className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-border bg-surface-raised shadow-xl">
          <div
            aria-label="Product suggestions"
            className="divide-y divide-border"
            id={listId}
            role="listbox"
          >
            {suggestedProducts.map((product, index) => (
              <button
                aria-selected={activeIndex === index}
                className={`flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition hover:bg-soft focus-visible:bg-soft ${
                  activeIndex === index ? "bg-soft" : "bg-surface-raised"
                }`}
                id={`${listId}-option-${index}`}
                key={product.id}
                onClick={() => selectSuggestion(product)}
                onMouseDown={(event) => event.preventDefault()}
                role="option"
                type="button"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {product.name}
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted">
                    {product.category}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-foreground">
                  {formatProductPrice(product.price)}
                </span>
              </button>
            ))}
          </div>
          <p aria-live="polite" className="px-4 py-3 text-xs text-muted" role="status">
            {statusMessage}
          </p>
        </div>
      ) : null}
    </form>
  );
}
