"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { getCartApiErrorMessage } from "@/lib/api/cart";
import {
  getProductApiErrorMessage,
  getProductsByIds,
} from "@/lib/api/products";
import { formatCartAmount } from "@/lib/format-cart-amount";
import {
  getCurrentPathWithQuery,
  getLoginPath,
} from "@/lib/auth/redirects";
import type { CartItemResponse } from "@/types/cart";
import type { ProductResponse } from "@/types/product";

type ProductMetadataState =
  | { status: "loading" }
  | { status: "loaded"; productsById: Map<number, ProductResponse> }
  | { status: "error"; message: string };

export default function CartPage() {
  const router = useRouter();
  const auth = useAuth();
  const {
    cart,
    status: cartStatus,
    error: cartError,
    isMutating,
    cartNotice,
    setCartNotice,
    refreshCart,
    updateItem,
    removeItem,
    clearItems,
  } = useCart();
  const [actionError, setActionError] = useState<string | null>(null);
  const [productMetadata, setProductMetadata] =
    useState<ProductMetadataState>({ status: "loading" });
  const hasCartItems = cartStatus === "loaded" && (cart?.items.length ?? 0) > 0;
  const productIds = useMemo(
    () => {
      const ids = cart?.items
        .map((item) => item.product_id)
        .filter((id) => Number.isSafeInteger(id) && id > 0) ?? [];
      return [...new Set(ids)].sort((left, right) => left - right);
    },
    [cart?.items],
  );

  useEffect(() => {
    if (
      auth.status === "unauthenticated" ||
      (auth.status === "authenticated" &&
        (auth.user?.role !== "customer" || !auth.sessionActive))
    ) {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
    }
  }, [auth.sessionActive, auth.status, auth.user?.role, router]);

  useEffect(() => {
    if (
      !hasCartItems ||
      productMetadata.status !== "loading" ||
      productIds.length === 0
    ) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void getProductsByIds(productIds, controller.signal)
      .then((products) => {
        if (active) {
          setProductMetadata({
            status: "loaded",
            productsById: new Map(
              products.map((product) => [product.id, product]),
            ),
          });
        }
      })
      .catch((error: unknown) => {
        if (active && !controller.signal.aborted) {
          setProductMetadata({
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [hasCartItems, productIds, productMetadata.status]);

  async function handleRetry() {
    setActionError(null);
    await refreshCart().catch(() => undefined);
  }

  async function handleQuantityChange(
    item: CartItemResponse,
    quantity: number,
  ) {
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      return;
    }

    setActionError(null);
    try {
      await updateItem(item.id, quantity);
    } catch (error) {
      setActionError(getCartApiErrorMessage(error));
    }
  }

  async function handleDecrease(item: CartItemResponse) {
    if (item.quantity === 1) {
      await handleRemove(item);
      return;
    }

    await handleQuantityChange(item, item.quantity - 1);
  }

  async function handleRemove(item: CartItemResponse) {
    setActionError(null);
    try {
      await removeItem(item.id);
    } catch (error) {
      setActionError(getCartApiErrorMessage(error));
    }
  }

  async function handleClearCart() {
    if (!window.confirm("Remove all items from your shopping cart?")) {
      return;
    }

    setActionError(null);
    try {
      await clearItems();
    } catch (error) {
      setActionError(getCartApiErrorMessage(error));
    }
  }

  const pageContent = (() => {
    if (auth.status === "loading" || auth.status === "unauthenticated") {
      return (
        <div className="flex min-h-64 items-center justify-center">
          <LoadingIndicator
            label={
              auth.status === "unauthenticated"
                ? "Redirecting to sign in..."
                : "Restoring your session..."
            }
          />
        </div>
      );
    }

    if (auth.status === "error") {
      return (
        <ErrorState
          title="Your session could not be verified"
          message={
            auth.sessionMessage ??
            "Please try again after checking your connection."
          }
        />
      );
    }

    if (auth.user?.role !== "customer" || !auth.sessionActive) {
      return (
        <div className="flex min-h-64 items-center justify-center">
          <LoadingIndicator label="Redirecting to sign in..." />
        </div>
      );
    }

    if (cartStatus === "loading") {
      return (
        <div className="flex min-h-64 items-center justify-center">
          <LoadingIndicator label="Loading your cart..." />
        </div>
      );
    }

    if (cartStatus === "error") {
      return (
        <div className="grid gap-5">
          <ErrorState
            title="Your cart could not be loaded"
            message={cartError ?? "Please try again."}
          />
          <Button
            className="justify-self-start"
            disabled={isMutating}
            onClick={() => void handleRetry()}
            variant="outline"
          >
            Try again
          </Button>
        </div>
      );
    }

    if (cartStatus !== "loaded" || !cart) {
      return null;
    }

    if (cart.items.length === 0) {
      return (
        <div className="grid gap-6">
          <EmptyState
            title="Your cart is empty"
            description="Browse the product catalogue and add something you love."
          />
          <Link
            href="/products"
            className="justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Browse products
          </Link>
        </div>
      );
    }

    return (
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-label="Cart items" className="grid gap-4">
          {productMetadata.status === "error" ? (
            <div className="grid gap-3">
              <ErrorState
                title="Product availability could not be loaded"
                message={`${productMetadata.message} Cart quantity changes are still validated by the cart service.`}
              />
              <Button
                className="justify-self-start"
                onClick={() => setProductMetadata({ status: "loading" })}
                variant="outline"
              >
                Retry product information
              </Button>
            </div>
          ) : null}
          {actionError ? (
            <ErrorState title="Cart update failed" message={actionError} />
          ) : null}
          {cart.items.map((item) => {
            const product =
              productMetadata.status === "loaded"
                ? productMetadata.productsById.get(item.product_id)
                : undefined;

            return (
              <Card
                key={item.id}
                className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
              >
                <div className="min-w-0">
                  <Link
                    href={`/products/${item.product_id}`}
                    className="font-semibold text-foreground hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    {item.product_name}
                  </Link>
                  {product ? (
                    <p className="mt-1 text-sm text-muted">{product.category}</p>
                  ) : null}
                  <p className="mt-2 text-sm text-muted">
                    Unit price: {formatCartAmount(item.unit_price)}
                  </p>
                  {product ? (
                    <p className="mt-1 text-xs text-muted">
                      {product.stock > 0
                        ? `${product.stock} currently available`
                        : "Currently out of stock"}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
                  <div
                    role="group"
                    aria-label={`Quantity controls for ${item.product_name}`}
                    className="inline-flex items-center gap-2"
                  >
                    <Button
                      aria-label={`Decrease ${item.product_name} quantity`}
                      disabled={isMutating}
                      onClick={() => void handleDecrease(item)}
                      variant="outline"
                    >
                      −
                    </Button>
                    <output
                      aria-live="polite"
                      className="min-w-8 text-center text-sm font-semibold"
                    >
                      {item.quantity}
                    </output>
                    <Button
                      aria-label={`Increase ${item.product_name} quantity`}
                      disabled={
                        isMutating ||
                        productMetadata.status === "loading" ||
                        (product !== undefined &&
                          item.quantity >= product.stock)
                      }
                      onClick={() =>
                        void handleQuantityChange(item, item.quantity + 1)
                      }
                      variant="outline"
                    >
                      +
                    </Button>
                  </div>

                  <div className="min-w-28 text-right">
                    <p className="text-xs text-muted">Line total</p>
                    <p className="font-semibold text-foreground">
                      {formatCartAmount(item.line_total)}
                    </p>
                  </div>

                  <Button
                    aria-label={`Remove ${item.product_name} from cart`}
                    disabled={isMutating}
                    onClick={() => void handleRemove(item)}
                    variant="ghost"
                  >
                    Remove
                  </Button>
                </div>
              </Card>
            );
          })}
        </section>

        <Card className="grid gap-5 p-6 lg:sticky lg:top-6">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              Cart summary
            </h2>
            <p className="mt-1 text-sm text-muted">
              Estimated total; coupon discounts are applied at checkout.
            </p>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-5">
            <span className="text-sm text-muted">Merchandise subtotal</span>
            <span className="font-medium text-foreground">
              {formatCartAmount(cart.total_amount)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-muted">Delivery</span>
            <span className="font-medium text-foreground">
              {Number(cart.delivery_fee) === 0
                ? "Free"
                : formatCartAmount(cart.delivery_fee)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <span className="font-semibold text-foreground">
              Estimated total
            </span>
            <span className="text-xl font-semibold text-foreground">
              {formatCartAmount(cart.estimated_total_amount)}
            </span>
          </div>
          <p className="text-xs leading-5 text-muted">
            All prices are inclusive of applicable taxes. Standard delivery is
            ₹49 when the merchandise subtotal before coupons is under ₹499, and
            free at ₹499 and above.
          </p>
          <Button
            disabled={isMutating}
            onClick={() => void handleClearCart()}
            variant="outline"
          >
            Clear cart
          </Button>
          {hasCartItems && !isMutating ? (
            <Link
              href="/checkout"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-conversion px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-conversion/20 transition-all duration-200 ease-out hover:bg-conversion-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Checkout
            </Link>
          ) : null}
          <Link
            href="/products"
            className="text-center text-sm font-semibold text-brand hover:text-brand-dark"
          >
            Continue shopping
          </Link>
        </Card>
      </div>
    );
  })();

  return (
      <main className="flex-1 py-12 sm:py-16">
        <Container>
          <div className="mb-9 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Your selections
            </p>
            <h1 className="mt-3 font-editorial text-5xl font-normal tracking-tight text-foreground sm:text-6xl">
              Shopping cart
            </h1>
            <p className="mt-4 leading-7 text-muted">
              Review and update items saved to your customer account.
            </p>
          </div>
          {cartNotice ? (
            <div
              role={cartNotice.kind === "warning" ? "alert" : "status"}
              className={`mb-6 flex items-start justify-between gap-4 rounded-2xl border px-5 py-4 text-sm leading-6 ${
                cartNotice.kind === "warning"
                  ? "border-amber-200 bg-amber-50 text-amber-950"
                  : "border-brand/20 bg-soft text-foreground"
              }`}
            >
              <p>{cartNotice.message}</p>
              <Button
                aria-label="Dismiss reorder message"
                className="shrink-0"
                onClick={() => setCartNotice(null)}
                variant="ghost"
              >
                Dismiss
              </Button>
            </div>
          ) : null}
          {pageContent}
        </Container>
      </main>
  );
}
