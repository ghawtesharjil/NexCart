"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { ApiError } from "@/lib/api/client";
import { getCartApiErrorMessage } from "@/lib/api/cart";
import {
  getCurrentPathWithQuery,
  getLoginPath,
} from "@/lib/auth/redirects";
import {
  getProductApiErrorMessage,
  getProductsByIds,
} from "@/lib/api/products";
import type { CartResponse } from "@/types/cart";
import type { OrderResponse } from "@/types/order";

interface ReorderItem {
  productId: number;
  productName: string;
  quantity: number;
}

interface ReorderOrderButtonProps {
  order: OrderResponse;
}

function getQuantityInCart(
  cart: CartResponse,
  productId: number,
): number | null {
  let quantity = 0;
  for (const item of cart.items) {
    if (item.product_id !== productId) {
      continue;
    }

    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      quantity > Number.MAX_SAFE_INTEGER - item.quantity
    ) {
      return null;
    }
    quantity += item.quantity;
  }
  return quantity;
}

export function ReorderOrderButton({ order }: ReorderOrderButtonProps) {
  const auth = useAuth();
  const router = useRouter();
  const { addItem, isMutating, refreshCart, setCartNotice } =
    useCart();
  const [isReordering, setIsReordering] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryBlocked, setRetryBlocked] = useState(false);
  const requestInFlight = useRef(false);
  const customerId = auth.user?.id;

  if (
    auth.status !== "authenticated" ||
    auth.user?.role !== "customer" ||
    !auth.user.is_active ||
    !auth.sessionActive ||
    customerId !== order.user_id ||
    order.status !== "cancelled"
  ) {
    return null;
  }

  async function handleReorder() {
    if (requestInFlight.current || isMutating || retryBlocked) {
      return;
    }

    requestInFlight.current = true;
    setIsReordering(true);
    setErrorMessage(null);
    setCartNotice(null);

    try {
      if (order.items.length === 0) {
        setErrorMessage("This cancelled order has no items to reorder.");
        return;
      }

      let currentCart = await refreshCart();
      if (currentCart.user_id !== customerId) {
        throw new Error("The returned cart does not belong to this customer.");
      }

      const requestedItems = new Map<number, ReorderItem>();
      const invalidProductIds = new Set<number>();
      const issues: string[] = [];

      for (const item of order.items) {
        const productName = item.product_name || `Product #${item.product_id}`;
        if (
          !Number.isSafeInteger(item.product_id) ||
          item.product_id < 1 ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity < 1
        ) {
          issues.push(`${productName}: the order item could not be validated.`);
          continue;
        }

        const existing = requestedItems.get(item.product_id);
        const quantity = (existing?.quantity ?? 0) + item.quantity;
        if (!Number.isSafeInteger(quantity)) {
          invalidProductIds.add(item.product_id);
          requestedItems.delete(item.product_id);
          issues.push(
            `${productName}: the combined requested quantity exceeds the supported limit.`,
          );
          continue;
        }

        if (!invalidProductIds.has(item.product_id)) {
          requestedItems.set(item.product_id, {
            productId: item.product_id,
            productName,
            quantity,
          });
        }
      }

      let products;
      try {
        products = await getProductsByIds([...requestedItems.keys()]);
      } catch (error) {
        setErrorMessage(getProductApiErrorMessage(error));
        return;
      }

      const productsById = new Map(
        products.map((product) => [product.id, product]),
      );
      let addedProducts = 0;
      let addedQuantity = 0;
      let outcomeUncertain = false;

      for (const item of requestedItems.values()) {
        if (invalidProductIds.has(item.productId)) {
          issues.push(`${item.productName}: the requested quantity was invalid.`);
          continue;
        }

        const product = productsById.get(item.productId);
        if (!product) {
          issues.push(`${item.productName}: this product is no longer available.`);
          continue;
        }

        if (!Number.isSafeInteger(product.stock) || product.stock <= 0) {
          issues.push(`${item.productName}: this product is out of stock.`);
          continue;
        }

        const cartQuantity = getQuantityInCart(currentCart, item.productId);
        if (cartQuantity === null) {
          issues.push(
            `${item.productName}: the existing cart quantity could not be validated.`,
          );
          continue;
        }
        const availableQuantity = Math.max(0, product.stock - cartQuantity);
        if (availableQuantity === 0) {
          issues.push(
            `${item.productName}: your cart already uses the currently available stock.`,
          );
          continue;
        }

        const quantityToAdd = Math.min(item.quantity, availableQuantity);
        try {
          currentCart = await addItem(item.productId, quantityToAdd);
          if (currentCart.user_id !== customerId) {
            throw new Error("The returned cart does not belong to this customer.");
          }
          addedProducts += 1;
          addedQuantity += quantityToAdd;
          if (quantityToAdd < item.quantity) {
            issues.push(
              `${item.productName}: added ${quantityToAdd} of ${item.quantity} requested units due to current stock and cart limits.`,
            );
          }
        } catch (error) {
          if (error instanceof ApiError && [400, 404, 422].includes(error.status)) {
            issues.push(
              `${item.productName}: availability changed and the item could not be added.`,
            );
            continue;
          }

          if (error instanceof ApiError && [401, 403].includes(error.status)) {
            auth.signOut();
            router.replace(getLoginPath(getCurrentPathWithQuery()));
            return;
          }

          try {
            currentCart = await refreshCart();
            if (currentCart.user_id !== customerId) {
              throw new Error(
                "The refreshed cart does not belong to this customer.",
              );
            }
          } catch (refreshError) {
            if (
              refreshError instanceof ApiError &&
              [401, 403].includes(refreshError.status)
            ) {
              auth.signOut();
              router.replace(getLoginPath(getCurrentPathWithQuery()));
              return;
            }

            setRetryBlocked(true);
            setErrorMessage(
              `The last cart update could not be confirmed, and the cart could not be refreshed. ${getCartApiErrorMessage(refreshError)} Review your cart before trying again.`,
            );
            return;
          }

          issues.push(
            `${item.productName}: the update result could not be confirmed. Your cart was refreshed; review it before trying again.`,
          );
          outcomeUncertain = true;
          break;
        }
      }

      if (addedQuantity === 0 && !outcomeUncertain) {
        setErrorMessage(
          issues.length > 0
            ? `No items were added. ${issues.join(" ")}`
            : "No available items could be added from this cancelled order.",
        );
        return;
      }

      const summary =
        addedQuantity > 0
          ? `Added ${addedQuantity} unit${addedQuantity === 1 ? "" : "s"} across ${addedProducts} product${addedProducts === 1 ? "" : "s"} to your cart.`
          : "The cart update could not be fully confirmed.";
      const message =
        issues.length > 0
          ? `${summary} Items needing attention: ${issues.join(" ")} Review your cart before checkout.`
          : `${summary} Review current prices and quantities in your cart.`;

      setCartNotice({
        kind: issues.length > 0 || outcomeUncertain ? "warning" : "success",
        message,
      });
      router.push("/cart");
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        auth.signOut();
        router.replace(getLoginPath(getCurrentPathWithQuery()));
        return;
      }
      setErrorMessage(getCartApiErrorMessage(error));
    } finally {
      requestInFlight.current = false;
      setIsReordering(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-3">
      <Button
        disabled={isReordering || isMutating || retryBlocked}
        onClick={() => void handleReorder()}
        aria-busy={isReordering}
      >
        {isReordering ? "Adding items…" : "Reorder"}
      </Button>
      {errorMessage ? (
        <ErrorState title="Reorder needs attention" message={errorMessage} />
      ) : null}
      {retryBlocked ? (
        <Link
          href="/cart"
          className="text-sm font-semibold text-brand hover:text-brand-dark"
        >
          Review cart
        </Link>
      ) : null}
    </div>
  );
}
