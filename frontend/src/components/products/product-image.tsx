"use client";

import Image from "next/image";
import { useState, useSyncExternalStore } from "react";
import {
  cacheFailedImageUrl,
  isCloudinaryImageUrl,
  isImageUrlFailed,
  subscribeToFailedImages,
} from "../../lib/product-image-cache.mjs";

interface ProductImageProps {
  imageUrl: string | null | undefined;
  alt: string;
  className?: string;
  fit?: "cover" | "contain";
  sizes?: string;
  loading?: "eager" | "lazy";
  fetchPriority?: "high" | "low" | "auto";
  unoptimized?: boolean;
}

export function ProductImage({
  imageUrl,
  alt,
  className = "",
  fit = "cover",
  sizes = "100vw",
  loading,
  fetchPriority,
  unoptimized = false,
}: ProductImageProps) {
  const [loadedImageUrl, setLoadedImageUrl] = useState<string | null>(null);
  const candidateImageUrl = isCloudinaryImageUrl(imageUrl) ? imageUrl : null;
  const imageFailed = useSyncExternalStore(
    subscribeToFailedImages,
    () => isImageUrlFailed(candidateImageUrl),
    () => false,
  );
  const visibleImageUrl = imageFailed ? null : candidateImageUrl;

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden bg-soft ${className}`}
    >
      {visibleImageUrl ? (
        <>
          {loadedImageUrl !== visibleImageUrl ? (
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-pulse bg-soft"
            />
          ) : null}
          <Image
            alt={alt}
            className={`${
              fit === "contain" ? "object-contain" : "object-cover"
            } transition-opacity duration-200 ${
              loadedImageUrl === visibleImageUrl ? "opacity-100" : "opacity-0"
            }`}
            fill
            onError={() => {
              if (visibleImageUrl) {
                cacheFailedImageUrl(visibleImageUrl);
              }
            }}
            onLoad={() => setLoadedImageUrl(visibleImageUrl)}
            fetchPriority={fetchPriority}
            loading={loading}
            sizes={sizes}
            src={visibleImageUrl}
            unoptimized={unoptimized}
          />
        </>
      ) : (
        <div
          aria-label={alt ? `${alt} image unavailable` : "Product image unavailable"}
          className="absolute inset-0"
          role="img"
        >
          <span className="absolute -left-8 -top-8 h-32 w-32 rounded-full border-[18px] border-white/60" />
          <span className="absolute -bottom-12 -right-8 h-40 w-40 rounded-full bg-brand/10" />
          <svg
            aria-hidden="true"
            viewBox="0 0 64 64"
            fill="none"
            className="relative h-16 w-16 text-brand"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <path
              d="m12 22 20-10 20 10v22L32 54 12 44V22Z"
              strokeLinejoin="round"
            />
            <path d="m12 22 20 11 20-11M32 33v21" strokeLinejoin="round" />
            <path d="m22 17 20 11" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </div>
  );
}
