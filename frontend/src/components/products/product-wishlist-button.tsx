"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { useWishlist } from "@/components/products/wishlist-provider";

interface Announcement {
  message: string;
  isError: boolean;
}

export function ProductWishlistButton({
  productId,
  productName,
}: {
  productId: number;
  productName: string;
}) {
  const auth = useAuth();
  const {
    error,
    productIds,
    status,
    syncStatus,
    toggleProduct,
  } = useWishlist();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const isSaved = productIds.includes(productId);
  const disabled =
    (status !== "guest" && status !== "ready") ||
    syncStatus === "syncing";
  const wishlistLabel =
    status === "guest"
      ? "this device's wishlist"
      : "all your wishlists";

  async function handleToggle() {
    const result = await toggleProduct(productId);
    setAnnouncement({
      message: result.ok
        ? result.saved
          ? status === "guest"
            ? `${productName} saved on this device.`
            : `${productName} saved to your account wishlist.`
          : status === "guest"
            ? `${productName} removed from this device's wishlist.`
            : `${productName} removed from your account wishlists.`
        : result.message,
      isError: !result.ok,
    });
  }

  const canUseWishlist =
    auth.status === "unauthenticated" ||
    (auth.status === "authenticated" && auth.user?.role === "customer");

  if (!canUseWishlist) {
    return null;
  }

  return (
    <>
      <Button
        aria-label={
          isSaved
            ? `Remove ${productName} from ${wishlistLabel}`
            : `Save ${productName} to ${wishlistLabel}`
        }
        aria-pressed={isSaved}
        className="h-11 w-11 rounded-full border border-border bg-white/95 p-0 text-brand shadow-sm hover:bg-white"
        disabled={disabled}
        onClick={() => void handleToggle()}
        title={
          error ??
          (syncStatus === "syncing"
            ? "Wishlist items are syncing"
            : status === "guest"
              ? "Saved on this device only"
              : "Save to your account wishlist")
        }
        variant="outline"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill={isSaved ? "currentColor" : "none"}
          className="h-5 w-5"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path
            d="M20.8 8.8c0 5.2-8.8 10.1-8.8 10.1S3.2 14 3.2 8.8a4.4 4.4 0 0 1 8.8-.2 4.4 4.4 0 0 1 8.8.2Z"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </Button>
      <span
        aria-live="polite"
        className="sr-only"
        role={announcement?.isError ? "alert" : "status"}
      >
        {announcement?.message ||
          (error
            ? error
            : status === "guest"
              ? "Wishlist changes are saved on this device only."
              : "Wishlist changes are saved to your NexCart account.")}
      </span>
    </>
  );
}
