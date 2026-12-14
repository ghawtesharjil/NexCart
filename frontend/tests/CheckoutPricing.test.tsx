import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CheckoutForm } from "../src/components/checkout/checkout-form";
import { validateCoupon } from "../src/lib/api/coupons";

const cartPricing = vi.hoisted(() => ({
  subtotal: "450.00",
  deliveryFee: "49.00",
  estimatedTotal: "499.00",
}));

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionActive: true,
    signOut: vi.fn(),
    status: "authenticated",
    user: { id: 7, is_active: true, role: "customer" },
  }),
}));
vi.mock("@/components/cart/cart-provider", () => ({
  useCart: () => ({
    cart: {
      delivery_fee: cartPricing.deliveryFee,
      estimated_total_amount: cartPricing.estimatedTotal,
      items: [
        {
          id: 1,
          line_total: "450.00",
          product_id: 8,
          product_name: "Test product",
          quantity: 1,
          unit_price: "450.00",
        },
      ],
      total_amount: cartPricing.subtotal,
    },
    error: null,
    isMutating: false,
    refreshCart: vi.fn(),
    status: "loaded",
  }),
}));
vi.mock("@/components/orders/order-session-provider", () => ({
  useOrderSession: () => ({
    markCartRefreshFailed: vi.fn(),
    rememberOrder: vi.fn(),
  }),
}));
vi.mock("@/lib/api/coupons", () => ({
  validateCoupon: vi.fn(),
}));

describe("Checkout pricing", () => {
  afterEach(() => {
    cleanup();
    vi.mocked(validateCoupon).mockReset();
    cartPricing.subtotal = "450.00";
    cartPricing.deliveryFee = "49.00";
    cartPricing.estimatedTotal = "499.00";
  });

  it("shows delivery below the merchandise threshold and the final total", () => {
    render(<CheckoutForm />);

    expect(screen.getByText("Merchandise subtotal")).toBeTruthy();
    expect(screen.getAllByText("₹450.00")).toHaveLength(2);
    expect(screen.getByText("₹49.00")).toBeTruthy();
    expect(screen.getByText("₹499.00")).toBeTruthy();
    expect(
      screen.getByText(/All prices are inclusive of applicable taxes/),
    ).toBeTruthy();
    expect(screen.getByText(/merchandise subtotal before coupons/i)).toBeTruthy();
    for (const [label, href] of [
      ["Terms of Service", "/terms"],
      ["Privacy Policy", "/privacy"],
      ["Shipping & Delivery", "/shipping"],
      ["Returns, Refunds & Payments", "/returns-policy"],
    ]) {
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(
        href,
      );
    }
  });

  it("keeps threshold-based free delivery after a merchandise coupon", async () => {
    cartPricing.subtotal = "500.00";
    cartPricing.deliveryFee = "0.00";
    cartPricing.estimatedTotal = "500.00";
    vi.mocked(validateCoupon).mockResolvedValueOnce({
      code: "SAVE10",
      subtotal_amount: "500.00",
      discount_amount: "50.00",
      delivery_fee: "0.00",
      total_amount: "450.00",
    });
    render(<CheckoutForm />);

    fireEvent.change(screen.getByRole("textbox", { name: "Coupon code" }), {
      target: { value: "SAVE10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await screen.findByText(/SAVE10 applied/);
    await waitFor(() => {
      expect(validateCoupon).toHaveBeenCalledWith(
        true,
        "SAVE10",
      );
    });
    expect(screen.getByText("₹500.00")).toBeTruthy();
    expect(screen.getByText("−₹50.00")).toBeTruthy();
    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.getAllByText("₹450.00")).toHaveLength(2);
  });
});
