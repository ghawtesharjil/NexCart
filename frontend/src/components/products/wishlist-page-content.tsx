"use client";

import { useEffect, useMemo, useState } from "react";
import { ProductGrid } from "@/components/products/product-grid";
import { useProductPreferences } from "@/components/products/product-preferences-provider";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  getProductApiErrorMessage,
  getProductsByIds,
} from "@/lib/api/products";
import type { ProductResponse } from "@/types/product";

type CatalogState =
  | { status: "idle" | "loading" }
  | { status: "loaded"; products: ProductResponse[] }
  | { status: "error"; message: string };

export function WishlistPageContent() {
  const {
    clearWishlist,
    error: preferencesError,
    retryLoad,
    status: preferencesStatus,
    wishlistIds,
  } = useProductPreferences();
  const [catalog, setCatalog] = useState<CatalogState>({ status: "idle" });
  const [reloadVersion, setReloadVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const hasSavedItems = wishlistIds.length > 0;

  useEffect(() => {
    if (preferencesStatus !== "ready" || !hasSavedItems) {
      return;
    }

    const controller = new AbortController();
    void getProductsByIds(wishlistIds, controller.signal)
      .then((products) => {
        setCatalog({ status: "loaded", products });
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
  }, [hasSavedItems, preferencesStatus, reloadVersion, wishlistIds]);

  const productById = useMemo(
    () =>
      new Map(
        catalog.status === "loaded"
          ? catalog.products.map((product) => [product.id, product])
          : [],
      ),
    [catalog],
  );
  const savedProducts =
    preferencesStatus === "ready"
      ? wishlistIds
          .map((id) => productById.get(id))
          .filter((product): product is ProductResponse => product !== undefined)
      : [];
  const unavailableSavedCount = wishlistIds.length - savedProducts.length;

  function handleClearWishlist() {
    const result = clearWishlist();
    setNotice(
      result.ok
        ? "Saved items cleared from this device."
        : result.message,
    );
  }

  let content;
  if (preferencesStatus === "loading") {
    content = (
      <div className="flex min-h-56 items-center justify-center">
        <LoadingIndicator label="Loading saved items..." />
      </div>
    );
  } else if (preferencesStatus === "error") {
    content = (
      <div className="grid gap-4">
        <ErrorState
          title="Saved items are unavailable"
          message={
            preferencesError ??
            "This browser could not load its local saved-items list."
          }
        />
        <Button
          className="justify-self-start"
          onClick={retryLoad}
          variant="outline"
        >
          Retry local storage
        </Button>
      </div>
    );
  } else if (wishlistIds.length === 0) {
    content = (
      <EmptyState
        title="No saved items yet"
        description="Use the heart on a product to save it to this device's wishlist."
      />
    );
  } else if (catalog.status === "loading" || catalog.status === "idle") {
    content = (
      <div className="flex min-h-56 items-center justify-center">
        <LoadingIndicator label="Loading your saved products..." />
      </div>
    );
  } else if (catalog.status === "error") {
    content = (
      <div className="grid gap-4">
        <ErrorState
          title="Saved products could not be loaded"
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
    );
  } else if (savedProducts.length === 0) {
    content = (
      <EmptyState
        title="Saved products are no longer available"
        description="These product listings are no longer in the live catalog. You can clear the saved IDs from this device."
      />
    );
  } else {
    content = (
      <div className="grid gap-4">
        {unavailableSavedCount > 0 ? (
          <p role="status" className="text-sm text-muted">
            {unavailableSavedCount} saved{" "}
            {unavailableSavedCount === 1 ? "product is" : "products are"} no
            longer available in the catalog.
          </p>
        ) : null}
        <ProductGrid label="Products saved on this device" products={savedProducts} />
      </div>
    );
  }

  return (
    <main className="flex-1 py-10 sm:py-14">
      <Container>
        <div className="mb-8 flex flex-col gap-4 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.15em] text-brand">
              This device only
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Saved items
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
              Your wishlist stores product IDs in this browser. It is not
              connected to your account or synchronized with other devices.
            </p>
          </div>
          {preferencesStatus === "ready" && wishlistIds.length > 0 ? (
            <Button onClick={handleClearWishlist} variant="outline">
              Clear wishlist
            </Button>
          ) : null}
        </div>
        {notice ? (
          <p
            aria-live="polite"
            className="mb-5 text-sm text-muted"
            role={notice.includes("cleared") ? "status" : "alert"}
          >
            {notice}
          </p>
        ) : null}
        {content}
      </Container>
    </main>
  );
}
