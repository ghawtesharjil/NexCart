import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductCard } from "../src/components/products/product-card";
import { ProductGrid } from "../src/components/products/product-grid";
import type { ProductResponse } from "../src/types/product";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("@/components/cart/add-to-cart-button", () => ({
  AddToCartButton: () => <button type="button">Add to cart</button>,
}));
vi.mock("@/components/products/product-image", () => ({
  ProductImage: ({
    alt,
    fetchPriority,
    loading,
  }: {
    alt: string;
    fetchPriority?: "high" | "low" | "auto";
    loading?: "eager" | "lazy";
  }) => (
    <span
      aria-label={alt}
      data-fetch-priority={fetchPriority}
      data-loading={loading}
      role="img"
    />
  ),
}));
vi.mock("@/components/products/product-wishlist-button", () => ({
  ProductWishlistButton: () => (
    <button type="button" aria-label="Save product">
      Save
    </button>
  ),
}));

const product: ProductResponse = {
  id: 42,
  name: "Compact USB-C Hub",
  description:
    "Seven-port aluminum hub with HDMI, Ethernet, and high-speed USB connections.",
  price: 2499,
  stock: 4,
  category: "Computer Accessories",
  vendor_id: null,
  image_url: null,
};

describe("ProductCard", () => {
  afterEach(() => cleanup());

  it("keeps listing cards compact while retaining essential product actions", () => {
    render(<ProductCard product={product} />);

    expect(screen.getByRole("heading", { name: product.name })).toBeTruthy();
    expect(screen.getByText(product.category)).toBeTruthy();
    expect(screen.getByText("₹2,499.00")).toBeTruthy();
    expect(screen.getByText("In stock")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: product.name }).getAttribute("data-loading"),
    ).toBe("lazy");
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeTruthy();
    expect(
      screen.queryByText(
        "Seven-port aluminum hub with HDMI, Ethernet, and high-speed USB connections.",
      ),
    ).toBeNull();
  });

  it("eager-loads only the first catalog card image with high fetch priority", () => {
    const secondProduct = { ...product, id: 43, name: "Wireless Mouse" };
    render(
      <ProductGrid
        label="Catalog products"
        prioritizeFirstImage
        products={[product, secondProduct]}
      />,
    );

    const firstImage = screen.getByRole("img", { name: product.name });
    const secondImage = screen.getByRole("img", { name: secondProduct.name });
    expect(firstImage.getAttribute("data-loading")).toBe("eager");
    expect(firstImage.getAttribute("data-fetch-priority")).toBe("high");
    expect(secondImage.getAttribute("data-loading")).toBe("lazy");
    expect(secondImage.getAttribute("data-fetch-priority")).toBeNull();
  });

  it("keeps all images lazy in non-catalog grids", () => {
    render(
      <ProductGrid
        label="Featured products"
        products={[product, { ...product, id: 43, name: "Wireless Mouse" }]}
      />,
    );

    for (const image of screen.getAllByRole("img")) {
      expect(image.getAttribute("data-loading")).toBe("lazy");
      expect(image.getAttribute("data-fetch-priority")).toBeNull();
    }
  });
});
