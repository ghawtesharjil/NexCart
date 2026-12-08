"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useProductPreferences } from "@/components/products/product-preferences-provider";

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
  const {
    error,
    status,
    toggleWishlist,
    wishlistIds,
  } = useProductPreferences();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const isSaved = wishlistIds.includes(productId);
  const disabled = status !== "ready";

  function handleToggle() {
    const result = toggleWishlist(productId);
    setAnnouncement({
      message: result.ok
        ? result.saved
          ? `${productName} saved on this device.`
          : `${productName} removed from this device's wishlist.`
        : result.message,
      isError: !result.ok,
    });
  }

  return (
    <>
      <Button
        aria-label={
          isSaved
            ? `Remove ${productName} from this device's wishlist`
            : `Save ${productName} to this device's wishlist`
        }
        aria-pressed={isSaved}
        className="h-11 w-11 rounded-full border border-border bg-white/95 p-0 text-brand shadow-sm hover:bg-white"
        disabled={disabled}
        onClick={handleToggle}
        title={
          error ??
          (status === "loading"
            ? "Loading saved items"
            : "Wishlist is stored on this device only")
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
            : "Wishlist changes are saved on this device only.")}
      </span>
    </>
  );
}
