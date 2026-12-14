import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VendorDashboardWorkspace } from "../src/components/vendor/vendor-dashboard-workspace";
import type { ProductResponse } from "../src/types/product";
import type { VendorOrderResponse } from "../src/types/order";

vi.mock("next/link", () => ({ default: "a" }));

const product: ProductResponse = {
  id: 42,
  name: "Compact USB-C Hub",
  description: "A test vendor product",
  price: 25.5,
  stock: 3,
  category: "Computer Accessories",
  vendor_id: 7,
  image_url: null,
};

const order: VendorOrderResponse = {
  order_id: 104,
  created_at: "2026-12-14T10:00:00Z",
  status: "processing",
  items: [
    {
      product_id: product.id,
      product_name: product.name,
      quantity: 1,
      unit_price: "25.50",
      line_total: "25.50",
      units_sold: 1,
      delivered_quantity: 0,
      sales_revenue: "25.50",
    },
  ],
};

describe("VendorDashboardWorkspace order status", () => {
  afterEach(() => cleanup());

  it("shows fulfillment status as view-only and admin-managed", () => {
    render(<VendorDashboardWorkspace products={[product]} orders={[order]} />);

    expect(
      screen.getByText(
        "Order counts for the selected performance view. Status is view-only for vendors; platform admins manage all fulfillment transitions.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("processing")).toBeTruthy();
  });
});
