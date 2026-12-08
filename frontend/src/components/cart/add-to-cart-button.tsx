"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/client";
import { getCartApiErrorMessage } from "@/lib/api/cart";

interface AddToCartButtonProps {
  productId: number;
  productName: string;
  quantity: number;
  stock: number;
  className?: string;
  label?: string;
  variant?: "primary" | "secondary" | "outline" | "ghost";
  onAdded?: () => void;
}

export function AddToCartButton({
  className,
  productId,
  productName,
  quantity,
  stock,
  label = "Add to cart",
  variant = "primary",
  onAdded,
}: AddToCartButtonProps) {
  const router = useRouter();
  const auth = useAuth();
  const { addItem, isMutating } = useCart();
  const [isAdding, setIsAdding] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  async function handleAdd() {
    setFeedback(null);

    if (auth.status === "unauthenticated") {
      const returnTo = `/products/${productId}`;
      router.push(`/login?returnTo=${encodeURIComponent(returnTo)}`);
      return;
    }

    if (auth.status !== "authenticated" || auth.user?.role !== "customer") {
      setFeedback({
        kind: "error",
        message:
          auth.sessionMessage ??
          "Sign in with an active customer account to add items to your cart.",
      });
      return;
    }

    if (!auth.accessToken) {
      router.push("/login");
      return;
    }

    if (quantity < 1 || quantity > stock) {
      setFeedback({
        kind: "error",
        message: `Choose a quantity between 1 and the ${stock} currently available.`,
      });
      return;
    }

    setIsAdding(true);
    try {
      await addItem(productId, quantity);
      setFeedback({
        kind: "success",
        message: `${productName} added to your cart.`,
      });
      onAdded?.();
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        const returnTo = `/products/${productId}`;
        router.push(`/login?returnTo=${encodeURIComponent(returnTo)}`);
        return;
      }

      setFeedback({
        kind: "error",
        message: getCartApiErrorMessage(error),
      });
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
          aria-live={feedback.kind === "success" ? "polite" : undefined}
          className={`mt-2 text-center text-xs ${
            feedback.kind === "success" ? "text-brand" : "text-red-700"
          }`}
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
