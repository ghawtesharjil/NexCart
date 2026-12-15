"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ProductImage } from "@/components/products/product-image";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getProductApiErrorMessage } from "@/lib/api/products";
import type {
  ProductCreate,
  ProductImageOperationResponse,
  ProductResponse,
} from "@/types/product";

interface VendorProductFormProps {
  initialProduct?: ProductResponse;
  onSubmit: (product: ProductCreate) => Promise<ProductResponse>;
  onUploadImage: (
    productId: number,
    file: File,
    onUploadProgress: (percentage: number) => void,
  ) => Promise<ProductImageOperationResponse>;
  onRemoveImage: (
    productId: number,
  ) => Promise<ProductImageOperationResponse>;
  onImageUploaded?: () => void;
  onImageRemoved?: () => void;
  successMessage: string;
  submitLabel: string;
}

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function VendorProductForm({
  initialProduct,
  onSubmit,
  onUploadImage,
  onRemoveImage,
  onImageUploaded,
  onImageRemoved,
  successMessage,
  submitLabel,
}: VendorProductFormProps) {
  const [name, setName] = useState(initialProduct?.name ?? "");
  const [price, setPrice] = useState(
    initialProduct ? String(initialProduct.price) : "",
  );
  const [category, setCategory] = useState(initialProduct?.category ?? "");
  const [description, setDescription] = useState(
    initialProduct?.description ?? "",
  );
  const [stock, setStock] = useState(
    initialProduct ? String(initialProduct.stock) : "0",
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedProduct, setSavedProduct] = useState<ProductResponse | null>(
    null,
  );
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(
    initialProduct?.image_url ?? null,
  );
  const [removeImage, setRemoveImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageStatus, setImageStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");
  const [imageProgress, setImageProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentProduct = savedProduct ?? initialProduct;
  const productFieldsDisabled =
    isSubmitting || (!initialProduct && Boolean(savedProduct));

  useEffect(() => {
    return () => {
      if (previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  function handleImageSelection(file: File | undefined) {
    setImageError(null);
    setImageStatus("idle");
    setRemoveImage(false);

    if (!file) {
      return;
    }

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setSelectedImage(null);
      setPreviewUrl(currentProduct?.image_url ?? null);
      setImageError("Choose a JPEG, PNG, or WebP image.");
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setSelectedImage(null);
      setPreviewUrl(currentProduct?.image_url ?? null);
      setImageError("Image files must be 5 MB or smaller.");
      return;
    }

    setSelectedImage(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setImageError(null);
    setSavedMessage(null);

    const parsedPrice = Number(price);
    const parsedStock = Number(stock);

    if (
      !name.trim() ||
      name.trim().length > 150 ||
      !category.trim() ||
      category.trim().length > 100
    ) {
      setFormError(
        "Enter a product name of at most 150 characters and a category of at most 100 characters.",
      );
      return;
    }

    if (
      !Number.isFinite(parsedPrice) ||
      parsedPrice <= 0 ||
      parsedPrice > 99999999.99 ||
      !Number.isSafeInteger(parsedPrice * 100)
    ) {
      setFormError(
        "Enter a price from ₹0.01 to ₹99,999,999.99 with at most two decimal places.",
      );
      return;
    }

    if (
      stock.trim() === "" ||
      !Number.isSafeInteger(parsedStock) ||
      parsedStock < 0
    ) {
      setFormError("Enter a whole-number stock amount of zero or more.");
      return;
    }

    setIsSubmitting(true);
    let imageOperationStarted = false;
    try {
      const productData: ProductCreate = {
        name: name.trim(),
        price: parsedPrice,
        category: category.trim(),
        description: description.trim() || null,
        stock: parsedStock,
      };
      let product: ProductResponse;

      if (initialProduct || !savedProduct) {
        product = await onSubmit(productData);
        setSavedProduct(product);
      } else {
        product = savedProduct;
      }

      let cleanupWarning: string | null = null;
      if (selectedImage) {
        imageOperationStarted = true;
        setImageStatus("uploading");
        setImageProgress(0);
        const result = await onUploadImage(product.id, selectedImage, (value) =>
          setImageProgress(value),
        );
        product = result.product;
        cleanupWarning = result.cleanup_warning;
        setPreviewUrl(product.image_url ?? null);
        setSelectedImage(null);
        setRemoveImage(false);
        setImageStatus("success");
        setImageProgress(100);
        setSavedProduct(product);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
        onImageUploaded?.();
      } else if (removeImage && product.image_url) {
        imageOperationStarted = true;
        const result = await onRemoveImage(product.id);
        product = result.product;
        cleanupWarning = result.cleanup_warning;
        setPreviewUrl(null);
        setRemoveImage(false);
        setImageStatus("success");
        setSavedProduct(product);
        onImageRemoved?.();
      }

      setSavedMessage(
        cleanupWarning
          ? `${successMessage} ${cleanupWarning}`
          : successMessage,
      );

      if (!initialProduct) {
        setName("");
        setPrice("");
        setCategory("");
        setDescription("");
        setStock("0");
        setSelectedImage(null);
        setPreviewUrl(null);
        setRemoveImage(false);
        setImageStatus("idle");
        setImageProgress(0);
        setSavedProduct(null);
      }
    } catch (error) {
      if (imageOperationStarted) {
        setImageStatus("error");
        setImageError(getProductApiErrorMessage(error));
        if (!initialProduct) {
          setSavedMessage(
            "The product was saved, but its image could not be updated. Retry the image operation.",
          );
        } else {
          setSavedMessage(
            "Product details were saved, but its image could not be updated. Retry the image operation.",
          );
        }
      } else {
        setFormError(getProductApiErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="p-6 sm:p-8">
      <form className="grid gap-5" noValidate onSubmit={handleSubmit}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            autoComplete="off"
            disabled={productFieldsDisabled}
            label="Product name"
            maxLength={150}
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />
          <Input
            disabled={productFieldsDisabled}
            label="Category"
            maxLength={100}
            onChange={(event) => setCategory(event.target.value)}
            required
            value={category}
          />
          <Input
            disabled={productFieldsDisabled}
            label="Price"
            max="99999999.99"
            min="0.01"
            onChange={(event) => setPrice(event.target.value)}
            required
            step="0.01"
            type="number"
            value={price}
          />
          <Input
            disabled={productFieldsDisabled}
            label="Stock"
            min="0"
            onChange={(event) => setStock(event.target.value)}
            required
            step="1"
            type="number"
            value={stock}
          />
        </div>
        <div className="grid gap-2">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor="product-description"
          >
            Description (optional)
          </label>
          <textarea
            className="min-h-28 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:bg-soft"
            disabled={productFieldsDisabled}
            id="product-description"
            onChange={(event) => setDescription(event.target.value)}
            value={description}
          />
        </div>
        <div className="grid gap-3">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor="product-image"
          >
            Product image (optional)
          </label>
          <input
            accept="image/jpeg,image/png,image/webp"
            className="block w-full text-sm text-muted file:mr-4 file:rounded-lg file:border-0 file:bg-soft file:px-4 file:py-2 file:font-semibold file:text-foreground hover:file:bg-brand/10 disabled:cursor-not-allowed"
            disabled={isSubmitting}
            id="product-image"
            onChange={(event) =>
              handleImageSelection(event.currentTarget.files?.[0])
            }
            ref={fileInputRef}
            type="file"
          />
          <p className="text-xs text-muted">
            JPEG, PNG, or WebP. Maximum file size: 5 MB.
          </p>
          {previewUrl && !removeImage ? (
            <div className="flex flex-wrap items-center gap-4">
              <ProductImage
                alt="Product image preview"
                imageUrl={previewUrl}
                sizes="128px"
                unoptimized={previewUrl.startsWith("blob:")}
                className="h-32 w-32 rounded-xl"
              />
              <Button
                disabled={isSubmitting}
                onClick={() => {
                  if (selectedImage) {
                    setSelectedImage(null);
                    setPreviewUrl(currentProduct?.image_url ?? null);
                    setRemoveImage(false);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                  } else {
                    setRemoveImage(true);
                    setPreviewUrl(null);
                  }
                  setImageError(null);
                  setImageStatus("idle");
                }}
                type="button"
                variant="outline"
              >
                {selectedImage ? "Clear selected image" : "Remove image"}
              </Button>
            </div>
          ) : removeImage ? (
            <div className="flex flex-wrap items-center gap-4">
              <p className="text-sm text-muted">
                Image will be removed on save.
              </p>
              <Button
                disabled={isSubmitting}
                onClick={() => {
                  setRemoveImage(false);
                  setPreviewUrl(currentProduct?.image_url ?? null);
                  setImageStatus("idle");
                }}
                type="button"
                variant="outline"
              >
                Keep current image
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted">
              No image selected. Products without an image use the default
              placeholder.
            </p>
          )}
          {imageStatus === "uploading" ? (
            <div className="grid gap-2" role="status">
              <p className="text-sm text-muted">
                Uploading image… {imageProgress}%
              </p>
              <div
                aria-label="Image upload progress"
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={imageProgress}
                className="h-2 overflow-hidden rounded-full bg-soft"
                role="progressbar"
              >
                <div
                  className="h-full rounded-full bg-brand transition-[width]"
                  style={{ width: `${imageProgress}%` }}
                />
              </div>
            </div>
          ) : null}
          {imageError ? (
            <p className="text-sm text-red-700" role="alert">
              {imageError}
            </p>
          ) : null}
          {imageStatus === "success" ? (
            <p className="text-sm font-medium text-brand" role="status">
              Image updated successfully.
            </p>
          ) : null}
        </div>
        {formError ? (
          <p className="text-sm text-red-700" role="alert">
            {formError}
          </p>
        ) : null}
        {savedMessage ? (
          <p className="text-sm font-medium text-brand" role="status">
            {savedMessage}
          </p>
        ) : null}
        <Button
          className="justify-self-start"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting
            ? imageStatus === "uploading"
              ? "Uploading…"
              : "Saving…"
            : imageStatus === "error" && (selectedImage || removeImage)
              ? "Retry image update"
              : savedProduct && !initialProduct
                ? "Retry image upload"
                : submitLabel}
        </Button>
      </form>
    </Card>
  );
}
