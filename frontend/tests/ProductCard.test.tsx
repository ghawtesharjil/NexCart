import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductCard } from "../src/components/products/product-card";
import type { ProductResponse } from "../src/types/product";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("@/components/cart/add-to-cart-button", () => ({
  AddToCartButton: () => <button type="button">Add to cart</button>,
}));
vi.mock("@/components/products/product-image", () => ({
  ProductImage: ({ alt }: { alt: string }) => (
    <span role="img" aria-label={alt} />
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
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeTruthy();
    expect(
      screen.queryByText(
        "Seven-port aluminum hub with HDMI, Ethernet, and high-speed USB connections.",
      ),
    ).toBeNull();
  });
});
