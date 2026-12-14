"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RoleGuard } from "@/components/auth/role-guard";
import { useAuth } from "@/components/auth/auth-provider";
import { VendorProductForm } from "@/components/vendor/vendor-product-form";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  getMyProducts,
  getProductApiErrorMessage,
  removeProductImage,
  uploadProductImage,
  updateProduct,
} from "@/lib/api/products";
import type { ProductCreate, ProductResponse } from "@/types/product";

type ProductState = {
  requestKey: string;
} & (
  | { status: "loading" }
  | { status: "loaded"; product: ProductResponse }
  | { status: "error"; message: string }
);

function EditVendorProduct({ productId }: { productId: string }) {
  const auth = useAuth();
  const [retryKey, setRetryKey] = useState(0);
  const requestKey = `${auth.user?.id ?? "anonymous"}:${productId}:${retryKey}`;
  const [productState, setProductState] = useState<ProductState>({
    requestKey: "",
    status: "loading",
  });
  const currentProductState =
    productState.requestKey === requestKey
      ? productState
      : { requestKey, status: "loading" as const };
  const parsedProductId = Number(productId);
  const validProductId =
    Number.isSafeInteger(parsedProductId) && parsedProductId > 0;

  useEffect(() => {
    if (
      !validProductId ||
      !auth.sessionActive ||
      auth.status !== "authenticated"
    ) {
      return;
    }

    const controller = new AbortController();
    void getMyProducts(auth.sessionActive, controller.signal)
      .then((products) => {
        if (controller.signal.aborted) {
          return;
        }

        const product = products.find(
          (item) => item.id === parsedProductId,
        );
        setProductState(
          product
            ? { requestKey, status: "loaded", product }
            : {
                requestKey,
                status: "error",
                message: "This product is not in your vendor listing.",
              },
        );
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setProductState({
            requestKey,
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [
    auth.sessionActive,
    auth.status,
    parsedProductId,
    requestKey,
    validProductId,
  ]);

  async function handleUpdate(product: ProductCreate) {
    if (!auth.sessionActive) {
      throw new Error("Your session is unavailable. Sign in again to continue.");
    }

    return updateProduct(auth.sessionActive, parsedProductId, product);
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

  if (!validProductId) {
    return (
      <Container className="max-w-3xl">
        <ErrorState
          title="Product unavailable"
          message="The product ID is invalid."
        />
      </Container>
    );
  }

  return (
    <Container className="max-w-3xl">
      <Link
        className="mb-7 inline-flex text-sm font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        href="/vendor/products"
      >
        ← Back to products
      </Link>
      <div className="mb-7">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
          Vendor workspace
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Edit product
        </h1>
      </div>
      {currentProductState.status === "loading" ? (
        <div className="flex min-h-48 items-center justify-center">
          <LoadingIndicator label="Loading your product…" />
        </div>
      ) : currentProductState.status === "error" ? (
        <div className="grid gap-5">
          <ErrorState
            title="Product could not be loaded"
            message={currentProductState.message}
          />
          <button
            className="inline-flex min-h-11 justify-self-start rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            onClick={() => setRetryKey((key) => key + 1)}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : (
        <VendorProductForm
          initialProduct={currentProductState.product}
          onRemoveImage={handleRemoveImage}
          onSubmit={handleUpdate}
          onUploadImage={handleUploadImage}
          successMessage="Product updated successfully."
          submitLabel="Save changes"
        />
      )}
    </Container>
  );
}

export function VendorProductEditor({ productId }: { productId: string }) {
  return (
    <RoleGuard role="vendor" requireApprovedVendor>
      <EditVendorProduct productId={productId} />
    </RoleGuard>
  );
}
