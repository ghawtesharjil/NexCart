"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { ProductImage } from "@/components/products/product-image";

interface ProductGalleryImage {
  src: string;
  alt: string;
}

interface ProductImageGalleryProps {
  images: readonly ProductGalleryImage[];
  productName: string;
}

export function ProductImageGallery({
  images,
  productName,
}: ProductImageGalleryProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const thumbnailRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedImage = images[selectedIndex];

  function closeZoom() {
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
    setIsZoomOpen(false);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isZoomOpen || !dialog || dialog.open) {
      return;
    }

    dialog.showModal();
    closeButtonRef.current?.focus();

    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [isZoomOpen]);

  function handleThumbnailKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (images.length < 2) {
      return;
    }

    let nextIndex = selectedIndex;
    if (event.key === "ArrowRight") {
      nextIndex = Math.min(selectedIndex + 1, images.length - 1);
    } else if (event.key === "ArrowLeft") {
      nextIndex = Math.max(selectedIndex - 1, 0);
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = images.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    setSelectedIndex(nextIndex);
    thumbnailRefs.current[nextIndex]?.focus();
  }

  if (!selectedImage) {
    return (
      <div className="overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-surface-raised to-soft p-3 shadow-[0_16px_42px_-32px_rgba(25,38,30,0.4)] sm:p-5">
        <ProductImage
          alt={productName}
          className="aspect-square w-full rounded-2xl"
          fit="contain"
          imageUrl={null}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="relative overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-surface-raised to-soft p-3 shadow-[0_16px_42px_-32px_rgba(25,38,30,0.4)] sm:p-5">
        <ProductImage
          alt={selectedImage.alt}
          className="aspect-square w-full rounded-2xl sm:max-h-[38rem]"
          fit="contain"
          imageUrl={selectedImage.src}
          loading="eager"
          sizes="(min-width: 1024px) 52vw, 100vw"
        />
        {selectedImage.src ? (
          <Button
            aria-label={`Enlarge image of ${productName}`}
            className="absolute bottom-5 right-5 z-10 h-11 w-11 rounded-full border border-border bg-surface-raised p-0 shadow-sm hover:bg-soft"
            onClick={() => setIsZoomOpen(true)}
            variant="outline"
          >
            <svg
              aria-hidden="true"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.8"
              viewBox="0 0 24 24"
            >
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path d="m16 16 4.5 4.5M10.8 7.8v6m-3-3h6" />
            </svg>
          </Button>
        ) : null}
      </div>

      {images.length > 1 ? (
        <div
          aria-label="Product image thumbnails"
          className="flex flex-wrap items-center gap-3"
          onKeyDown={handleThumbnailKeyDown}
          role="group"
        >
          {images.map((image, index) => (
            <button
              aria-current={index === selectedIndex ? "true" : undefined}
              aria-label={`Show image ${index + 1} of ${images.length}: ${image.alt}`}
              className={`h-20 w-20 overflow-hidden rounded-xl border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                index === selectedIndex
                  ? "border-brand"
                  : "border-border hover:border-brand/50"
              }`}
              key={`${image.src}-${index}`}
              onClick={() => setSelectedIndex(index)}
              ref={(element) => {
                thumbnailRefs.current[index] = element;
              }}
              type="button"
            >
              <ProductImage
                alt=""
                className="h-full w-full"
                fit="contain"
                imageUrl={image.src}
                sizes="80px"
              />
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <Button
              aria-label="Previous product image"
              disabled={selectedIndex === 0}
              onClick={() => setSelectedIndex((index) => index - 1)}
              variant="outline"
            >
              <span aria-hidden="true">←</span>
            </Button>
            <Button
              aria-label="Next product image"
              disabled={selectedIndex === images.length - 1}
              onClick={() => setSelectedIndex((index) => index + 1)}
              variant="outline"
            >
              <span aria-hidden="true">→</span>
            </Button>
          </div>
        </div>
      ) : null}

      <dialog
        aria-label={`Enlarged image of ${productName}`}
        className="m-auto max-h-[94dvh] w-[min(94vw,64rem)] overflow-hidden rounded-3xl border-0 bg-white p-3 shadow-2xl backdrop:bg-foreground/80 sm:p-5"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeZoom();
          }
        }}
        onCancel={(event) => {
          event.preventDefault();
          closeZoom();
        }}
        onClose={() => setIsZoomOpen(false)}
        ref={dialogRef}
      >
        <div className="mb-3 flex justify-end">
          <Button
            aria-label="Close enlarged image"
            className="h-11 w-11 px-0"
            onClick={closeZoom}
            ref={closeButtonRef}
            variant="outline"
          >
            <span aria-hidden="true">×</span>
          </Button>
        </div>
        {isZoomOpen ? (
          <ProductImage
            alt={selectedImage.alt}
            className="aspect-square max-h-[78dvh] w-full rounded-2xl"
            fit="contain"
            imageUrl={selectedImage.src}
            sizes="94vw"
          />
        ) : null}
      </dialog>
    </div>
  );
}
