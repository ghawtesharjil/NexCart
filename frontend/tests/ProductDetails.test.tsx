import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductDetails } from "../src/components/products/product-details";
import { getProductById } from "../src/lib/api/products";
import type { ProductResponse } from "../src/types/product";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/cart/add-to-cart-button", () => ({
  AddToCartButton: () => null,
}));
vi.mock("@/components/products/product-image-gallery", () => ({
  ProductImageGallery: () => null,
}));
vi.mock("@/components/products/product-reviews", () => ({
  ProductReviews: () => null,
}));
vi.mock("@/components/products/product-wishlist-button", () => ({
  ProductWishlistButton: () => null,
}));
vi.mock("@/components/products/product-preferences-provider", () => ({
  useProductPreferences: () => ({
    error: null,
    recordRecentlyViewed: vi.fn(),
    status: "loading",
  }),
}));
vi.mock("@/lib/api/products", () => ({
  getProductApiErrorMessage: () => "Could not reach the product service.",
  getProductById: vi.fn(),
}));

const product: ProductResponse = {
  id: 13,
  name: "Product 13",
  description: "Test product",
  price: 250,
  stock: 3,
  category: "Accessories",
  vendor_id: null,
  image_url: null,
};

describe("ProductDetails", () => {
  beforeEach(() => {
    vi.mocked(getProductById).mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("automatically retries a server error while keeping the loading UI visible", async () => {
    let resolveProduct!: (value: ProductResponse) => void;
    vi.mocked(getProductById).mockReturnValueOnce(
      new Promise<ProductResponse>((resolve) => {
        resolveProduct = resolve;
      }),
    );

    render(
      <ProductDetails
        initialState={{
          status: "error",
          message: "Could not reach the product service.",
        }}
        productId="13"
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("Loading product");
    expect(screen.queryByText("Product could not be loaded")).toBeNull();
    expect(getProductById).toHaveBeenCalledWith(13, expect.any(AbortSignal));

    await act(async () => {
      resolveProduct(product);
    });

    expect(
      await screen.findByRole("heading", { name: product.name }),
    ).toBeTruthy();
  });

  it("aborts an in-flight request when the component unmounts", () => {
    let requestSignal: AbortSignal | undefined;
    vi.mocked(getProductById).mockImplementationOnce((_productId, signal) => {
      requestSignal = signal;
      return new Promise<ProductResponse>(() => {});
    });

    const { unmount } = render(
      <ProductDetails
        initialState={{ status: "error", message: "Temporary failure." }}
        productId="13"
      />,
    );

    unmount();
    expect(requestSignal?.aborted).toBe(true);
  });
});
