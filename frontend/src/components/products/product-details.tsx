"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { ProductImageGallery } from "@/components/products/product-image-gallery";
import { ProductReviews } from "@/components/products/product-reviews";
import { ProductWishlistButton } from "@/components/products/product-wishlist-button";
import { useProductPreferences } from "@/components/products/product-preferences-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import { getProductApiErrorMessage, getProductById } from "@/lib/api/products";
import type { ProductDetailPageData } from "@/lib/product-detail-page-data";
import { formatProductPrice } from "@/lib/format-product-price";
import type { ProductResponse } from "@/types/product";

type ProductDetailsState =
  | { productId: string; status: "loading" }
  | { productId: string; status: "loaded"; product: ProductResponse }
  | { productId: string; status: "not-found" }
  | { productId: string; status: "error"; message: string };

type ProductDetailsInitialState = Extract<
  ProductDetailPageData,
  { status: "loaded" | "error" }
>;

function ProductNotFound() {
  return (
    <div className="grid gap-6">
      <EmptyState
        title="Product not found"
        description="This product may no longer be available, or its link may be incorrect."
      />
      <Link
        href="/products"
        className="justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        Back to products
      </Link>
    </div>
  );
}

export function ProductDetails({
  initialState,
  productId,
}: {
  initialState: ProductDetailsInitialState;
  productId: string;
}) {
  const router = useRouter();
  const {
    error: preferencesError,
    recordRecentlyViewed,
    status: preferencesStatus,
  } = useProductPreferences();
  const parsedId = /^[1-9]\d*$/.test(productId) ? Number(productId) : NaN;
  const isValidId = Number.isSafeInteger(parsedId) && parsedId > 0;
  const [quantitySelection, setQuantitySelection] = useState({
    productId,
    quantity: 1,
  });
  const [state, setState] = useState<ProductDetailsState>({
    ...initialState,
    productId,
  });
  const [retryVersion, setRetryVersion] = useState(0);

  useEffect(() => {
    if (!isValidId || retryVersion === 0) {
      return;
    }

    const controller = new AbortController();

    void getProductById(parsedId, controller.signal)
      .then((product) => {
        setState({ productId, status: "loaded", product });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        if (error instanceof ApiError && error.status === 404) {
          setState({ productId, status: "not-found" });
          return;
        }

        setState({
          productId,
          status: "error",
          message: getProductApiErrorMessage(error),
        });
      });

    return () => controller.abort();
  }, [isValidId, parsedId, productId, retryVersion]);

  useEffect(() => {
    if (
      state.status === "loaded" &&
      state.productId === productId &&
      preferencesStatus === "ready"
    ) {
      recordRecentlyViewed(state.product.id);
    }
  }, [preferencesStatus, productId, recordRecentlyViewed, state]);

  if (!isValidId) {
    return <ProductNotFound />;
  }

  if (state.productId !== productId || state.status === "loading") {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <LoadingIndicator label="Loading product..." />
      </div>
    );
  }

  if (state.status === "not-found") {
    return <ProductNotFound />;
  }

  if (state.status === "error") {
    return (
      <div className="grid gap-6">
        <ErrorState
          title="Product could not be loaded"
          message={state.message}
        />
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => {
              setState({ productId, status: "loading" });
              setRetryVersion((version) => version + 1);
            }}
            variant="outline"
          >
            Retry
          </Button>
          <Link
            className="inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold text-brand hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            href="/products"
          >
            Back to products
          </Link>
        </div>
      </div>
    );
  }

  const { product } = state;
  const selectedQuantity =
    quantitySelection.productId === productId
      ? quantitySelection.quantity
      : 1;

  return (
    <div className="grid gap-12">
    <article className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(20rem,0.9fr)] lg:gap-12">
      <ProductImageGallery
        images={
          product.image_url
            ? [{ src: product.image_url, alt: product.name }]
            : []
        }
        productName={product.name}
      />

      <div className="flex min-w-0 flex-col items-start">
        <Link
          className="text-sm font-semibold text-brand transition hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          href={`/products?category=${encodeURIComponent(product.category)}`}
        >
          ← {product.category}
        </Link>
        <h1 className="mt-5 text-3xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">
          {product.name}
        </h1>
        <p className="mt-5 text-3xl font-semibold tracking-tight text-foreground">
          {formatProductPrice(product.price)}
        </p>
        {preferencesError ? (
          <p className="mt-4 text-sm text-red-700" role="alert">
            {preferencesError}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p
            className={`text-sm font-medium ${
              product.stock > 0 ? "text-brand" : "text-muted"
            }`}
          >
            {product.stock > 0
              ? `In stock · ${product.stock} available`
              : "Out of stock"}
          </p>
          <ProductWishlistButton
            productId={product.id}
            productName={product.name}
          />
        </div>
        {product.vendor_id !== null ? (
          <p className="mt-4 text-sm text-muted">
            Listed by an active, approved NexCart seller. Seller identity is not
            included in the public product data.
          </p>
        ) : null}
        {product.description?.trim() ? (
          <p className="mt-6 whitespace-pre-line leading-7 text-foreground/80">
            {product.description}
          </p>
        ) : (
          <p className="mt-6 leading-7 text-muted">
            No description is available for this product.
          </p>
        )}
        {product.stock > 0 ? (
          <div
            role="group"
            aria-label="Select quantity"
            className="mt-6 inline-flex items-center gap-3"
          >
            <Button
              aria-label="Decrease quantity"
              disabled={selectedQuantity <= 1}
              onClick={() =>
                setQuantitySelection({
                  productId,
                  quantity: selectedQuantity - 1,
                })
              }
              variant="outline"
            >
              −
            </Button>
            <output aria-live="polite" className="min-w-8 text-center font-semibold">
              {selectedQuantity}
            </output>
            <Button
              aria-label="Increase quantity"
              disabled={selectedQuantity >= product.stock}
              onClick={() =>
                setQuantitySelection({
                  productId,
                  quantity: selectedQuantity + 1,
                })
              }
              variant="outline"
            >
              +
            </Button>
          </div>
        ) : null}
        <div
          aria-label="Purchase options"
          className="mt-8 grid w-full max-w-xl gap-3 sm:grid-cols-2"
          role="group"
        >
          <AddToCartButton
            className="w-full"
            productId={product.id}
            productName={product.name}
            quantity={selectedQuantity}
            stock={product.stock}
          />
          <AddToCartButton
            className="w-full"
            label="Buy now"
            onAdded={() => router.push("/checkout")}
            productId={product.id}
            productName={product.name}
            quantity={selectedQuantity}
            stock={product.stock}
            variant="outline"
          />
        </div>
      </div>
    </article>
    <ProductReviews productId={product.id} />
    </div>
  );
}
