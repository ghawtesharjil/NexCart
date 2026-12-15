import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OrderResponse } from "../src/types/order";

vi.mock("../src/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionActive: true,
    signOut: vi.fn(),
    user: { id: 7, role: "customer" },
  }),
}));
vi.mock("../src/lib/api/orders", () => ({
  getOrderTracking: vi.fn().mockResolvedValue({
    order_id: 21,
    current_status: "processing",
    delivered_at: null,
    events: [],
  }),
}));
vi.mock("../src/lib/api/returns", () => ({
  getMyReturnRequests: vi.fn().mockResolvedValue([]),
  createReturnRequest: vi.fn(),
}));

import { OrderActivity } from "../src/components/orders/order-activity";

const order: OrderResponse = {
  id: 21,
  user_id: 7,
  shipping_address: "21 Example Road, Pune",
  total_amount: "499.00",
  subtotal_amount: "450.00",
  discount_amount: "0.00",
  delivery_fee: "49.00",
  coupon_code: null,
  status: "processing",
  payment_status: "paid",
  customer_can_cancel: false,
  has_payment_session: false,
  razorpay_payment_id: "pay_example",
  created_at: "2026-12-15T10:00:00Z",
  delivered_at: null,
  customer_can_request_return: false,
  items: [],
  refund: null,
};

describe("customer order status activity", () => {
  afterEach(() => cleanup());

  it("labels the timeline as order status and disclaims carrier tracking and ETA", async () => {
    render(<OrderActivity order={order} />);

    expect(await screen.findByRole("heading", { name: "Order status" })).toBeTruthy();
    expect(
      screen.getByText(/updates show Sarvify's internal fulfillment stages/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/do not provide live carrier tracking or a delivery ETA/i),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Order tracking" })).toBeNull();
  });
});
