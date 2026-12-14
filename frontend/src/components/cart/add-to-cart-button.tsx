"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/client";
import { getCartApiErrorMessage } from "@/lib/api/cart";
import { getLoginPath } from "@/lib/auth/redirects";

interface AddToCartButtonProps {
  productId: number;
  quantity: number;
  stock: number;
  className?: string;
  label?: string;
  variant?: "primary" | "conversion" | "secondary" | "outline" | "ghost";
  onAdded?: () => void;
}

export function AddToCartButton({
  className,
  productId,
  quantity,
  stock,
  label = "Add to cart",
  variant = "conversion",
  onAdded,
}: AddToCartButtonProps) {
  const router = useRouter();
  const auth = useAuth();
  const { addItem, isMutating, openCartDrawer } = useCart();
  const [isAdding, setIsAdding] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleAdd() {
    setFeedback(null);

    if (auth.status === "unauthenticated") {
      const returnTo = `/products/${productId}`;
      router.push(getLoginPath(returnTo));
      return;
    }

    if (auth.status !== "authenticated" || auth.user?.role !== "customer") {
      setFeedback(
        auth.sessionMessage ??
          "Sign in with an active customer account to add items to your cart.",
      );
      return;
    }

    if (!auth.sessionActive) {
      router.push(getLoginPath(`/products/${productId}`));
      return;
    }

    if (quantity < 1 || quantity > stock) {
      setFeedback(
        `Choose a quantity between 1 and the ${stock} currently available.`,
      );
      return;
    }

    setIsAdding(true);
    try {
      await addItem(productId, quantity);
      if (onAdded) {
        onAdded();
      } else {
        openCartDrawer();
      }
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        const returnTo = `/products/${productId}`;
        router.push(getLoginPath(returnTo));
        return;
      }

      setFeedback(getCartApiErrorMessage(error));
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <div className={className}>
      <Button
        className="w-full"
        disabled={
          isAdding ||
          isMutating ||
          auth.status === "loading" ||
          stock < 1
        }
        onClick={() => void handleAdd()}
        variant={variant}
      >
        {isAdding ? "Adding..." : label}
      </Button>
      {feedback ? (
        <p
          className="mt-2 text-center text-xs text-red-700"
          role="alert"
        >
          {feedback}
        </p>
      ) : null}
    </div>
  );
}
