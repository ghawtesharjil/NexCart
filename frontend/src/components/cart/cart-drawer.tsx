"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCart } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { ProductImage } from "@/components/products/product-image";
import { getCartApiErrorMessage } from "@/lib/api/cart";
import {
  getProductApiErrorMessage,
  getProductsByIds,
} from "@/lib/api/products";
import { formatCartAmount } from "@/lib/format-cart-amount";
import type { ProductResponse } from "@/types/product";

type ProductMetadataState =
  | { requestKey: string; status: "loading" }
  | {
      requestKey: string;
      status: "loaded";
      productsById: Map<number, ProductResponse>;
    }
  | { requestKey: string; status: "error"; message: string };

export function CartDrawer() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const {
    cart,
    status,
    error,
    isMutating,
    isCartDrawerOpen,
    closeCartDrawer,
    updateItem,
    removeItem,
  } = useCart();
  const [actionError, setActionError] = useState<string | null>(null);
  const productIds = useMemo(
    () =>
      [
        ...new Set(
          cart?.items
            .map((item) => item.product_id)
            .filter((id) => Number.isSafeInteger(id) && id > 0) ?? [],
        ),
      ].sort((left, right) => left - right),
    [cart?.items],
  );
  const requestKey = productIds.join(",");
  const [metadata, setMetadata] = useState<ProductMetadataState>({
    requestKey: "",
    status: "loading",
  });
  const metadataError =
    metadata.requestKey === requestKey && metadata.status === "error"
      ? metadata.message
      : null;
  const productsById =
    metadata.requestKey === requestKey && metadata.status === "loaded"
      ? metadata.productsById
      : new Map<number, ProductResponse>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (isCartDrawerOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isCartDrawerOpen && dialog.open) {
      dialog.close();
    }
  }, [isCartDrawerOpen]);

  useEffect(() => {
    if (!isCartDrawerOpen || productIds.length === 0) {
      return;
    }

    const controller = new AbortController();
    let active = true;
    void getProductsByIds(productIds, controller.signal)
      .then((products) => {
        if (active) {
          setMetadata({
            requestKey,
            status: "loaded",
            productsById: new Map(
              products.map((product) => [product.id, product]),
            ),
          });
        }
      })
      .catch((cause: unknown) => {
        if (active && !controller.signal.aborted) {
          setMetadata({
            requestKey,
            status: "error",
            message: getProductApiErrorMessage(cause),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [isCartDrawerOpen, productIds, requestKey]);

  async function handleQuantityChange(itemId: number, quantity: number) {
    setActionError(null);
    try {
      if (quantity < 1) {
        await removeItem(itemId);
      } else {
        await updateItem(itemId, quantity);
      }
    } catch (cause) {
      setActionError(getCartApiErrorMessage(cause));
    }
  }

  return (
    <dialog
      aria-labelledby="cart-drawer-title"
      className="fixed inset-y-0 right-0 m-0 h-dvh max-h-dvh w-full max-w-[26.25rem] border-l border-border bg-white p-0 text-foreground shadow-2xl backdrop:bg-foreground/40 open:animate-[cart-drawer-enter_250ms_ease-out]"
      onCancel={(event) => {
        event.preventDefault();
        closeCartDrawer();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeCartDrawer();
        }
      }}
      onClose={closeCartDrawer}
      ref={dialogRef}
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.02em]" id="cart-drawer-title">
              Your cart
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              {cart?.items.reduce((count, item) => count + item.quantity, 0) ?? 0}{" "}
              items
            </p>
          </div>
          <Button
            aria-label="Close shopping cart"
            className="h-10 w-10 rounded-full px-0"
            onClick={closeCartDrawer}
            variant="outline"
          >
            <span aria-hidden="true">×</span>
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          {status === "loading" ? (
            <p className="py-8 text-sm text-muted" role="status">
              Loading your cart…
            </p>
          ) : status === "error" ? (
            <p className="py-8 text-sm text-danger" role="alert">
              {error ?? "Your cart could not be loaded."}
            </p>
          ) : !cart || cart.items.length === 0 ? (
            <div className="py-10 text-center">
              <p className="font-medium">Your cart is empty</p>
              <p className="mt-2 text-sm text-muted">
                Browse the catalog to find something for your everyday.
              </p>
              <Button
                className="mt-5"
                onClick={closeCartDrawer}
                variant="outline"
              >
                Continue shopping
              </Button>
            </div>
          ) : (
            <>
              {metadataError ? (
                <p className="border-b border-border py-3 text-xs text-danger" role="status">
                  Product images are unavailable. Cart quantities and prices
                  remain available. {metadataError}
                </p>
              ) : null}
              {actionError ? (
                <p className="border-b border-border py-3 text-sm text-danger" role="alert">
                  {actionError}
                </p>
              ) : null}
              <ul className="divide-y divide-border">
                {cart.items.map((item) => {
                  const product = productsById.get(item.product_id);
                  return (
                    <li className="flex gap-3 py-5" key={item.id}>
                      <Link
                        aria-label={`View ${item.product_name}`}
                        className="h-20 w-20 shrink-0 overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        href={`/products/${item.product_id}`}
                        onClick={closeCartDrawer}
                      >
                        <ProductImage
                          alt={item.product_name}
                          className="h-full w-full"
                          fit="contain"
                          imageUrl={product?.image_url}
                          sizes="80px"
                        />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            className="line-clamp-2 text-sm font-medium leading-5 text-foreground hover:text-brand"
                            href={`/products/${item.product_id}`}
                            onClick={closeCartDrawer}
                          >
                            {item.product_name}
                          </Link>
                          <Button
                            aria-label={`Remove ${item.product_name} from cart`}
                            className="h-8 w-8 shrink-0 rounded-full px-0"
                            disabled={isMutating}
                            onClick={() => void handleQuantityChange(item.id, 0)}
                            variant="ghost"
                          >
                            <span aria-hidden="true">×</span>
                          </Button>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-3">
                          <div
                            aria-label={`Quantity ${item.quantity}`}
                            className="inline-flex items-center gap-1 rounded-full border border-border p-1"
                          >
                            <Button
                              aria-label={`Decrease ${item.product_name} quantity`}
                              className="h-8 w-8 rounded-full px-0"
                              disabled={isMutating}
                              onClick={() =>
                                void handleQuantityChange(
                                  item.id,
                                  item.quantity - 1,
                                )
                              }
                              variant="ghost"
                            >
                              −
                            </Button>
                            <span className="min-w-6 text-center text-sm tabular-nums">
                              {item.quantity}
                            </span>
                            <Button
                              aria-label={`Increase ${item.product_name} quantity`}
                              className="h-8 w-8 rounded-full px-0"
                              disabled={
                                isMutating ||
                                (product !== undefined &&
                                  item.quantity >= product.stock)
                              }
                              onClick={() =>
                                void handleQuantityChange(
                                  item.id,
                                  item.quantity + 1,
                                )
                              }
                              variant="ghost"
                            >
                              +
                            </Button>
                          </div>
                          <span className="shrink-0 text-sm font-semibold tabular-nums">
                            {formatCartAmount(item.line_total)}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        {cart && cart.items.length > 0 ? (
          <footer className="grid gap-3 border-t border-border bg-soft/70 px-5 py-5">
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm text-muted">Merchandise subtotal</span>
              <span className="font-medium tabular-nums">
                {formatCartAmount(cart.total_amount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm text-muted">Delivery</span>
              <span className="font-medium tabular-nums">
                {Number(cart.delivery_fee) === 0
                  ? "Free"
                  : formatCartAmount(cart.delivery_fee)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
              <span className="font-semibold">Estimated total</span>
              <span className="text-lg font-bold tabular-nums">
                {formatCartAmount(cart.estimated_total_amount)}
              </span>
            </div>
            <p className="text-xs leading-5 text-muted">
              All prices include applicable taxes. Delivery is ₹49 when the
              merchandise subtotal before coupons is under ₹499, and free at
              ₹499; coupons do not discount delivery.
            </p>
            <Link
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-conversion px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-conversion/20 transition-all duration-200 ease-out hover:bg-conversion-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              href="/checkout"
              onClick={closeCartDrawer}
            >
              Proceed to checkout
            </Link>
            <Button onClick={closeCartDrawer} variant="outline">
              Continue shopping
            </Button>
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}
