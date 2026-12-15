import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OrderResponse } from "../src/types/order";

const paymentMocks = vi.hoisted(() => ({
  checkoutOpened: vi.fn(),
  checkoutOptions: null as unknown,
  createPaymentOrder: vi.fn(),
  verifyPayment: vi.fn(),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionActive: true,
    signOut: vi.fn(),
    status: "authenticated",
    user: { id: 7, is_active: true, role: "customer" },
  }),
}));
vi.mock("@/lib/api/orders", () => ({
  getOrderApiErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : "Payment failed.",
}));
vi.mock("@/lib/api/payments", () => ({
  createPaymentOrder: paymentMocks.createPaymentOrder,
  verifyPayment: paymentMocks.verifyPayment,
}));
vi.mock("next/script", async () => {
  const React = await import("react");
  return {
    default: function MockScript({
      onReady,
    }: {
      onReady?: () => void;
    }) {
      React.useEffect(() => {
        onReady?.();
      }, [onReady]);
      return null;
    },
  };
});

import { PayNowButton } from "../src/components/orders/pay-now-button";

const order: OrderResponse = {
  id: 21,
  user_id: 7,
  shipping_address: "21 Example Road, Pune",
  total_amount: "499.00",
  subtotal_amount: "450.00",
  discount_amount: "0.00",
  delivery_fee: "49.00",
  coupon_code: null,
  status: "pending",
  payment_status: "pending",
  customer_can_cancel: false,
  has_payment_session: false,
  razorpay_payment_id: null,
  created_at: "2026-12-15T10:00:00Z",
  delivered_at: null,
  customer_can_request_return: false,
  items: [],
  refund: null,
};

describe("PayNowButton", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("opens Razorpay Checkout with a production live key returned by the backend", async () => {
    paymentMocks.createPaymentOrder.mockResolvedValue({
      order_id: order.id,
      razorpay_order_id: "order_test_fixture",
      razorpay_key_id: "rzp_live_public_fixture",
      amount: 49900,
      currency: "INR",
    });
    const checkout = {
      open: paymentMocks.checkoutOpened,
      on: vi.fn(),
    };
    class MockRazorpay {
      constructor(options: unknown) {
        paymentMocks.checkoutOptions = options;
      }

      open = checkout.open;
      on = checkout.on;
    }
    Object.defineProperty(window, "Razorpay", {
      configurable: true,
      value: MockRazorpay,
    });

    render(
      <PayNowButton
        order={order}
        onPaymentConfirmed={vi.fn()}
        onRefreshOrder={async () => order}
      />,
    );

    const payButton = await screen.findByRole("button", { name: "Pay Now" });
    await waitFor(() => expect(payButton.hasAttribute("disabled")).toBe(false));
    fireEvent.click(payButton);

    await waitFor(() => expect(paymentMocks.checkoutOpened).toHaveBeenCalled());
    expect(paymentMocks.checkoutOptions).toMatchObject({
      key: "rzp_live_public_fixture",
      name: "Sarvify",
    });
  });
});
