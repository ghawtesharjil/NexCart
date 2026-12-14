"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { HomepageHero } from "@/components/home/homepage-hero";
import { ProductSection } from "@/components/home/product-section";
import { CustomerWishlistLink } from "@/components/products/customer-wishlist-link";
import { useProductPreferences } from "@/components/products/product-preferences-provider";
import { ProductSearchBox } from "@/components/products/product-search-box";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import {
  getProductApiErrorMessage,
  getProductCatalog,
  getProductCategories,
  getProductsByIds,
} from "@/lib/api/products";
import type {
  ProductCategoryResponse,
  ProductResponse,
} from "@/types/product";

type CatalogState =
  | { status: "loading" }
  | {
      status: "loaded";
      products: ProductResponse[];
      categories: ProductCategoryResponse[];
      fashionCategory: string | null;
      fashionProducts: ProductResponse[];
      electronicsCategory: string | null;
      electronicsProducts: ProductResponse[];
    }
  | { status: "error"; message: string };

function CategoryTile({
  category,
  index,
}: {
  category: ProductCategoryResponse;
  index: number;
}) {
  const tileTone = [
    "bg-brand-soft text-brand",
    "bg-conversion-soft text-conversion-dark",
    "bg-[#eaf5f8] text-[#185d69]",
    "bg-[#eef5f8] text-[#315d76]",
  ][index % 4];

  return (
    <Link
      href={`/products?category=${encodeURIComponent(category.name)}`}
      className="group flex min-h-36 flex-col justify-between rounded-3xl border border-border/80 bg-surface-raised p-4 shadow-[0_10px_30px_-24px_rgba(25,38,30,0.38)] transition-all duration-200 ease-out hover:-translate-y-1 hover:border-brand/35 hover:shadow-[0_18px_38px_-24px_rgba(25,38,30,0.4)] sm:min-h-40 sm:p-5"
    >
      <span
        aria-hidden="true"
        className={`flex h-11 w-11 items-center justify-center rounded-2xl ${tileTone}`}
      >
        <svg
          aria-hidden="true"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <path d="M3.5 10.1V4.5h5.6l11.4 11.4-4.6 4.6-12.4-12.4Z" />
          <circle cx="7.1" cy="7.1" r=".65" fill="currentColor" />
        </svg>
      </span>
      <span>
        <span className="block font-semibold text-foreground transition group-hover:text-brand">
          {category.name}
        </span>
        <span className="mt-1 block text-xs text-muted">
          {category.count} {category.count === 1 ? "product" : "products"}
        </span>
      </span>
    </Link>
  );
}

function TrustHighlights() {
  const highlights = [
    {
      title: "Payments are verified",
      description:
        "Sarvify confirms payment status with Razorpay before marking an order paid.",
      icon: "✓",
    },
    {
      title: "Active sellers",
      description:
        "The public catalog includes listings from active, approved vendor accounts.",
      icon: "S",
    },
    {
      title: "Availability is checked",
      description:
        "The order service checks current stock when an order is placed.",
      icon: "↗",
    },
  ];

  return (
    <section className="border-y border-border/80 bg-surface/75 py-12 sm:py-16">
      <Container>
        <div className="mb-8 max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.15em] text-brand">
            A marketplace built with care
          </p>
          <h2 className="mt-3 font-editorial text-3xl font-normal tracking-tight text-foreground sm:text-4xl">
            Clear details. Verified steps.
          </h2>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {highlights.map((highlight) => (
            <li
              key={highlight.title}
              className="rounded-3xl border border-border/80 bg-surface-raised p-5 shadow-[0_10px_30px_-24px_rgba(25,38,30,0.28)] sm:p-6"
            >
              <span
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-soft font-semibold text-brand"
              >
                {highlight.icon}
              </span>
              <h3 className="mt-4 font-semibold text-foreground">
                {highlight.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                {highlight.description}
              </p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function MarketplaceBanners() {
  return (
    <section aria-label="Explore Sarvify" className="py-12 sm:py-16">
      <Container className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col items-start justify-between gap-6 rounded-[2rem] border border-border/80 bg-gradient-to-br from-surface-raised to-[#e6f7f9] p-6 shadow-[0_18px_42px_-30px_rgba(18,27,49,0.2)] sm:p-8">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-brand">
              For curious shoppers
            </p>
            <h2 className="mt-3 font-editorial text-3xl font-normal tracking-tight text-foreground">
              Find a new everyday favourite.
            </h2>
            <p className="mt-2 max-w-md text-sm leading-6 text-muted">
              Browse real listings from active Sarvify sellers.
            </p>
          </div>
          <Link
            href="/products"
            className="inline-flex min-h-11 items-center rounded-xl bg-conversion px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-conversion/20 transition-all duration-200 ease-out hover:bg-conversion-dark"
          >
            Browse products
            <span aria-hidden="true" className="ml-2">
              →
            </span>
          </Link>
        </div>
        <div className="relative isolate flex flex-col items-start justify-between gap-6 overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#007781] to-brand-ink p-6 text-white shadow-[0_18px_42px_-30px_rgba(18,27,49,0.55)] sm:p-8">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#9ee8ef]">
              For independent sellers
            </p>
            <h2 className="mt-3 font-editorial text-3xl font-normal tracking-tight">
              Bring your products to Sarvify.
            </h2>
            <p className="mt-2 max-w-md text-sm leading-6 text-white/75">
              Create a vendor account and submit your profile for review.
            </p>
          </div>
          <Link
            href="/register"
            className="inline-flex min-h-11 items-center rounded-xl bg-surface-raised px-4 py-2.5 text-sm font-semibold text-foreground shadow-sm transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md"
          >
            Get started
            <span aria-hidden="true" className="ml-2">
              →
            </span>
          </Link>
        </div>
      </Container>
    </section>
  );
}

export function HomepageExperience() {
  const [catalog, setCatalog] = useState<CatalogState>({ status: "loading" });
  const [reloadVersion, setReloadVersion] = useState(0);
  const [recentlyViewed, setRecentlyViewed] = useState<
    | { key: string; status: "loaded"; products: ProductResponse[] }
    | { key: string; status: "error"; message: string }
    | { key: string; status: "loading" }
  >({ key: "", status: "loading" });
  const {
    error: preferencesError,
    recentlyViewedIds,
    status: preferencesStatus,
  } = useProductPreferences();

  useEffect(() => {
    const controller = new AbortController();

    async function loadCatalog() {
      try {
        const [catalogPage, categories] = await Promise.all([
          getProductCatalog(
            { page: 1, pageSize: 8, sort: "catalog" },
            controller.signal,
          ),
          getProductCategories(controller.signal),
        ]);
        const fashionCategory =
          categories.find((item) =>
            /fashion|apparel|clothing|lifestyle|beauty/i.test(item.name),
          )?.name ?? null;
        const electronicsCategory =
          categories.find((item) => /electronics?/i.test(item.name))?.name ??
          null;
        const [fashionPage, electronicsPage] = await Promise.all([
          fashionCategory
            ? getProductCatalog(
                {
                  category: fashionCategory,
                  page: 1,
                  pageSize: 4,
                  sort: "catalog",
                },
                controller.signal,
              )
            : Promise.resolve(null),
          electronicsCategory
            ? getProductCatalog(
                {
                  category: electronicsCategory,
                  page: 1,
                  pageSize: 4,
                  sort: "catalog",
                },
                controller.signal,
              )
            : Promise.resolve(null),
        ]);

        if (!controller.signal.aborted) {
          setCatalog({
            status: "loaded",
            products: catalogPage.items,
            categories,
            fashionCategory,
            fashionProducts: fashionPage?.items ?? [],
            electronicsCategory,
            electronicsProducts: electronicsPage?.items ?? [],
          });
        }
      } catch (error: unknown) {
        if (!controller.signal.aborted) {
          setCatalog({
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      }
    }

    void loadCatalog();

    return () => controller.abort();
  }, [reloadVersion]);

  const recentRequestKey =
    preferencesStatus === "ready" ? recentlyViewedIds.join(",") : "";

  useEffect(() => {
    if (preferencesStatus !== "ready" || recentlyViewedIds.length === 0) {
      return;
    }

    const controller = new AbortController();
    const requestKey = recentlyViewedIds.join(",");
    void getProductsByIds(recentlyViewedIds, controller.signal)
      .then((products) => {
        if (!controller.signal.aborted) {
          setRecentlyViewed({
            key: requestKey,
            status: "loaded",
            products,
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRecentlyViewed({
            key: requestKey,
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [preferencesStatus, recentlyViewedIds]);

  const categories = catalog.status === "loaded" ? catalog.categories : [];
  const fashionCategory =
    catalog.status === "loaded" ? catalog.fashionCategory : null;
  const fashionProducts =
    catalog.status === "loaded" ? catalog.fashionProducts : [];
  const electronicsCategory =
    catalog.status === "loaded" ? catalog.electronicsCategory : null;
  const electronicsProducts =
    catalog.status === "loaded" ? catalog.electronicsProducts : [];
  const recentlyViewedProducts =
    recentlyViewed.key === recentRequestKey &&
    recentlyViewed.status === "loaded"
      ? recentlyViewed.products
      : [];
  const recentlyViewedError =
    recentlyViewed.key === recentRequestKey &&
    recentlyViewed.status === "error"
      ? recentlyViewed.message
      : null;

  return (
    <>
      <HomepageHero />

      {preferencesError ? (
        <Container>
          <p className="py-3 text-sm text-red-700" role="alert">
            {preferencesError}
          </p>
        </Container>
      ) : null}
      {recentlyViewedError ? (
        <Container>
          <p className="py-3 text-sm text-red-700" role="alert">
            Recently viewed products could not be loaded: {recentlyViewedError}
          </p>
        </Container>
      ) : null}

      <section
        aria-label="Search Sarvify products"
        className="border-b border-border bg-surface py-5 sm:py-6"
      >
        <Container>
          <div className="mx-auto max-w-3xl">
            <ProductSearchBox className="w-full" variant="home" />
            <CustomerWishlistLink
              className="mt-3 inline-flex text-sm font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              View saved items
            </CustomerWishlistLink>
          </div>
        </Container>
      </section>

      <section
        aria-labelledby="category-heading"
        className="py-12 sm:py-16"
        id="shop-by-category"
      >
        <Container>
          <div className="mb-6">
            <p className="text-sm font-semibold uppercase tracking-[0.15em] text-brand">
              Start with a category
            </p>
            <h2
              className="mt-2 font-editorial text-3xl font-normal tracking-tight text-foreground sm:text-4xl"
              id="category-heading"
            >
              Shop by category
            </h2>
          </div>
          {catalog.status === "loading" ? (
            <div
              aria-busy="true"
              aria-label="Loading product categories"
              className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6"
            >
              {Array.from({ length: 6 }, (_, index) => (
                <div
                  aria-hidden="true"
                  className="h-36 animate-pulse rounded-2xl bg-soft sm:h-40"
                  key={index}
                />
              ))}
            </div>
          ) : catalog.status === "loaded" && categories.length > 0 ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {categories.slice(0, 12).map((category, index) => (
                <li key={category.name}>
                  <CategoryTile category={category} index={index} />
                </li>
              ))}
            </ul>
          ) : catalog.status === "loaded" ? (
            <EmptyState
              title="Categories are on the way"
              description="Categories will appear here when approved sellers add products to the catalog."
            />
          ) : (
            <p className="text-sm text-muted">
              Categories are unavailable until the catalog can be loaded.
            </p>
          )}
        </Container>
      </section>

      <div className="border-y border-border bg-background">
        <Container>
          {catalog.status === "loading" ? (
            <div className="grid gap-6">
              <div className="h-8 w-56 animate-pulse rounded-lg bg-soft" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5">
                {Array.from({ length: 4 }, (_, index) => (
                  <div
                    aria-hidden="true"
                    className="aspect-[4/5] animate-pulse rounded-2xl bg-soft"
                    key={index}
                  />
                ))}
              </div>
            </div>
          ) : catalog.status === "error" ? (
            <div className="grid gap-4">
              <ErrorState
                title="The live catalog could not be loaded"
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
                Retry catalog
              </Button>
            </div>
          ) : catalog.products.length === 0 ? (
            <EmptyState
              title="No products available yet"
              description="Products from active, approved Sarvify sellers will appear here."
            />
          ) : (
            <>
              <ProductSection
                actionLabel="View full catalog"
                description="Current seller-listed prices and availability. The catalog does not provide sale prices or discount data."
                id="catalog-highlights"
                products={catalog.products.slice(0, 4)}
                title="Explore the live catalog"
              />
            </>
          )}
        </Container>
      </div>

      {catalog.status === "loaded" && catalog.products.length > 0 ? (
        <>
          {fashionCategory && fashionProducts.length > 0 ? (
            <div className="border-b border-border">
              <Container>
                <ProductSection
                  actionHref={`/products?category=${encodeURIComponent(
                    fashionCategory,
                  )}`}
                  actionLabel={`Explore ${fashionCategory}`}
                  description="A selection of live listings in fashion, apparel and lifestyle categories."
                  products={fashionProducts.slice(0, 4)}
                  title="Fashion & lifestyle"
                />
              </Container>
            </div>
          ) : null}

          {electronicsCategory && electronicsProducts.length > 0 ? (
            <div className="border-b border-border">
              <Container>
                <ProductSection
                  actionHref={`/products?category=${encodeURIComponent(
                    electronicsCategory,
                  )}`}
                  actionLabel={`Explore ${electronicsCategory}`}
                  description="Products from matching electronics categories in the current catalog."
                  products={electronicsProducts.slice(0, 4)}
                  title="Electronics"
                />
              </Container>
            </div>
          ) : null}

          {catalog.products.length > 4 ? (
            <Container>
              <ProductSection
                description="More products from the catalog, shown in API order. This list is not personalized."
                products={catalog.products.slice(4, 8)}
                title="More to explore"
              />
            </Container>
          ) : null}

          {recentlyViewedProducts.length > 0 ? (
            <div className="border-y border-border bg-white">
              <Container>
                <ProductSection
                  actionHref="/products"
                  actionLabel="Continue browsing"
                  description="Recently viewed on this device. Product IDs only are stored locally; nothing is synchronized to your account."
                  products={recentlyViewedProducts.slice(0, 4)}
                  title="Recently viewed"
                />
              </Container>
            </div>
          ) : null}
        </>
      ) : null}

      <MarketplaceBanners />
      <TrustHighlights />
    </>
  );
}
