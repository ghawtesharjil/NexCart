"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RoleGuard } from "@/components/auth/role-guard";
import { useAuth } from "@/components/auth/auth-provider";
import { VendorProductForm } from "@/components/vendor/vendor-product-form";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ProductImage } from "@/components/products/product-image";
import {
  createProduct,
  getMyProducts,
  getProductApiErrorMessage,
  removeProductImage,
  uploadProductImage,
} from "@/lib/api/products";
import { formatProductPrice } from "@/lib/format-product-price";
import type { ProductCreate, ProductResponse } from "@/types/product";

type ProductListState = {
  requestKey: string;
} & (
  | { status: "loading" }
  | { status: "loaded"; products: ProductResponse[] }
  | { status: "error"; message: string }
);

function ManageVendorProducts() {
  const auth = useAuth();
  const [retryKey, setRetryKey] = useState(0);
  const requestKey = `${auth.user?.id ?? "anonymous"}:${retryKey}`;
  const [loadState, setLoadState] = useState<ProductListState>({
    requestKey: "",
    status: "loading",
  });
  const currentLoadState =
    loadState.requestKey === requestKey
      ? loadState
      : { requestKey, status: "loading" as const };

  useEffect(() => {
    if (!auth.sessionActive || auth.status !== "authenticated") {
      return;
    }

    const controller = new AbortController();
    void getMyProducts(auth.sessionActive, controller.signal)
      .then((products) => {
        if (!controller.signal.aborted) {
          setLoadState({ requestKey, status: "loaded", products });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadState({
            requestKey,
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [auth.sessionActive, auth.status, requestKey]);

  async function handleCreate(product: ProductCreate) {
    if (!auth.sessionActive) {
      throw new Error("Your session is unavailable. Sign in again to continue.");
    }

    const createdProduct = await createProduct(auth.sessionActive, product);
    setRetryKey((key) => key + 1);
    return createdProduct;
  }

  async function handleUploadImage(
    productId: number,
    file: File,
    onUploadProgress: (percentage: number) => void,
  ) {
    if (!auth.sessionActive) {
      throw new Error("Your session is unavailable. Sign in again to continue.");
    }

    return uploadProductImage(
      auth.sessionActive,
      productId,
      file,
      onUploadProgress,
    );
  }

  async function handleRemoveImage(productId: number) {
    if (!auth.sessionActive) {
      throw new Error("Your session is unavailable. Sign in again to continue.");
    }

    return removeProductImage(auth.sessionActive, productId);
  }

  return (
    <Container className="max-w-5xl">
      <div className="mb-9">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
          Vendor workspace
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
          Manage Products
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-muted">
          Add products to your storefront and keep your own listings up to date.
        </p>
      </div>

      <section aria-labelledby="create-product-heading" className="mb-12">
        <h2
          className="mb-5 text-2xl font-semibold tracking-tight text-foreground"
          id="create-product-heading"
        >
          Add a product
        </h2>
        <VendorProductForm
          onImageRemoved={() => setRetryKey((key) => key + 1)}
          onImageUploaded={() => setRetryKey((key) => key + 1)}
          onRemoveImage={handleRemoveImage}
          onSubmit={handleCreate}
          onUploadImage={handleUploadImage}
          successMessage="Product created successfully."
          submitLabel="Create product"
        />
      </section>

      <section aria-labelledby="your-products-heading">
        <h2
          className="mb-5 text-2xl font-semibold tracking-tight text-foreground"
          id="your-products-heading"
        >
          Your products
        </h2>
        {currentLoadState.status === "loading" ? (
          <Card className="p-7 sm:p-10">
            <LoadingIndicator label="Loading your products…" />
          </Card>
        ) : currentLoadState.status === "error" ? (
          <div className="grid gap-5">
            <ErrorState
              title="Your products could not be loaded"
              message={currentLoadState.message}
            />
            <button
              className="inline-flex min-h-11 justify-self-start rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              onClick={() => setRetryKey((key) => key + 1)}
              type="button"
            >
              Try again
            </button>
          </div>
        ) : currentLoadState.products.length === 0 ? (
          <EmptyState
            title="No products yet"
            description="Create your first product using the form above. Your listings will appear here."
          />
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {currentLoadState.products.map((product) => (
              <li key={product.id}>
                <Card className="flex h-full flex-col gap-5 p-5 sm:p-6">
                  <div className="flex min-w-0 items-start gap-4">
                    <ProductImage
                      alt={product.name}
                      imageUrl={product.image_url}
                      sizes="80px"
                      className="h-20 w-20 shrink-0 rounded-xl sm:h-24 sm:w-24"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand">
                        {product.category}
                      </p>
                      <h3 className="mt-2 truncate text-lg font-semibold text-foreground">
                        {product.name}
                      </h3>
                      {product.description?.trim() ? (
                        <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">
                          {product.description}
                        </p>
                      ) : null}
                      <p className="mt-3 text-sm text-muted">
                        {formatProductPrice(product.price)} · {product.stock} in
                        stock
                      </p>
                    </div>
                  </div>
                  <Link
                    aria-label={`Edit ${product.name}`}
                    className="inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    href={`/vendor/products/${product.id}/edit`}
                  >
                    Edit
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Container>
  );
}

export default function VendorProductsPage() {
  return (
    <RoleGuard role="vendor" requireApprovedVendor>
      <ManageVendorProducts />
    </RoleGuard>
  );
}
