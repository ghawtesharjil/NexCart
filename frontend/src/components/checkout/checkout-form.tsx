"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart } from "@/components/cart/cart-provider";
import { useOrderSession } from "@/components/orders/order-session-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  createOrder,
  getAmbiguousOrderSubmissionMessage,
  getOrderApiErrorMessage,
  isAmbiguousOrderSubmissionError,
} from "@/lib/api/orders";
import {
  getCurrentPathWithQuery,
  getLoginPath,
} from "@/lib/auth/redirects";
import { validateCoupon } from "@/lib/api/coupons";
import { formatCartAmount } from "@/lib/format-cart-amount";
import { ApiError } from "@/lib/api/client";
import type { CouponValidation } from "@/types/phase6";

type SubmissionState = "idle" | "submitting" | "ambiguous" | "created";

export function CheckoutForm() {
  const router = useRouter();
  const auth = useAuth();
  const {
    cart,
    status: cartStatus,
    error: cartError,
    isMutating,
    refreshCart,
  } = useCart();
  const { rememberOrder, markCartRefreshFailed } = useOrderSession();
  const [shippingAddress, setShippingAddress] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [cartRetryError, setCartRetryError] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponPreview, setCouponPreview] =
    useState<CouponValidation | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponPending, setCouponPending] = useState(false);
  const [submissionState, setSubmissionState] =
    useState<SubmissionState>("idle");
  const submissionInFlight = useRef(false);
  const orderCreated = useRef(false);

  async function handleApplyCoupon() {
    if (!auth.sessionActive || auth.user?.role !== "customer") {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
      return;
    }

    const code = couponCode.trim();
    if (code.length < 3 || code.length > 32) {
      setCouponError("Enter a coupon code between 3 and 32 characters.");
      return;
    }

    setCouponPending(true);
    setCouponError(null);
    setCouponPreview(null);
    try {
      const preview = await validateCoupon(auth.sessionActive, code);
      setCouponCode(preview.code);
      setCouponPreview(preview);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        auth.signOut();
        router.replace(getLoginPath(getCurrentPathWithQuery()));
      } else {
        setCouponError(getOrderApiErrorMessage(error));
      }
    } finally {
      setCouponPending(false);
    }
  }

  useEffect(() => {
    if (orderCreated.current) {
      return;
    }

    if (
      auth.status === "unauthenticated" ||
      (auth.status === "authenticated" &&
        (auth.user?.role !== "customer" || !auth.sessionActive))
    ) {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
    }
  }, [auth.sessionActive, auth.status, auth.user?.role, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current || submissionState === "ambiguous") {
      return;
    }
    if (couponPending) {
      setSubmissionError("Wait for coupon validation to finish before placing your order.");
      return;
    }

    const normalizedAddress = shippingAddress.trim();
    if (normalizedAddress.length < 10 || normalizedAddress.length > 1000) {
      setAddressError("Enter a shipping address between 10 and 1000 characters.");
      return;
    }

    setAddressError(null);
    setSubmissionError(null);

    if (
      !auth.sessionActive ||
      auth.user?.role !== "customer" ||
      !auth.user.is_active
    ) {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
      return;
    }

    if (cartStatus !== "loaded" || !cart || cart.items.length === 0) {
      setSubmissionError("Your cart is empty. Add items before placing an order.");
      return;
    }

    if (isMutating) {
      setSubmissionError("Wait for the current cart update to finish, then try again.");
      return;
    }

    submissionInFlight.current = true;
    setSubmissionState("submitting");

    try {
      const order = await createOrder(auth.sessionActive, {
        shipping_address: normalizedAddress,
        coupon_code: couponPreview?.code ?? undefined,
      });

      rememberOrder(order);
      orderCreated.current = true;
      setSubmissionState("created");

      try {
        await refreshCart();
      } catch {
        markCartRefreshFailed(order.id);
      }

      router.replace(`/orders/${order.id}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        submissionInFlight.current = false;
        auth.signOut();
        router.replace(getLoginPath(getCurrentPathWithQuery()));
        return;
      }

      const ambiguous = isAmbiguousOrderSubmissionError(error);
      setSubmissionError(
        ambiguous
          ? getAmbiguousOrderSubmissionMessage()
          : getOrderApiErrorMessage(error),
      );
      setSubmissionState(ambiguous ? "ambiguous" : "idle");
      submissionInFlight.current = ambiguous;
    }
  }

  let content;
  if (auth.status === "loading") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Restoring your customer session..." />
      </Card>
    );
  } else if (auth.status === "error") {
    content = (
      <ErrorState
        title="Your session could not be verified"
        message={
          auth.sessionMessage ??
          "Check your connection, then sign in again before checkout."
        }
      />
    );
  } else if (auth.status === "unauthenticated") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Redirecting to sign in..." />
      </Card>
    );
  } else if (auth.user?.role !== "customer" || !auth.sessionActive) {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Redirecting to sign in..." />
      </Card>
    );
  } else if (!auth.user.is_active) {
    content = (
      <ErrorState
        title="Active customer account required"
        message="This account is inactive and cannot place orders. Sign in with an active customer account."
      />
    );
  } else if (cartStatus === "loading") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Loading your cart..." />
      </Card>
    );
  } else if (cartStatus === "error") {
    content = (
      <div className="grid gap-5">
        <ErrorState
          title="Checkout could not load your cart"
          message={
            cartRetryError ??
            cartError ??
            "Try loading your cart again."
          }
        />
        <Button
          className="justify-self-start"
          onClick={() => {
            setCartRetryError(null);
            void refreshCart().catch((error: unknown) =>
              setCartRetryError(getOrderApiErrorMessage(error)),
            );
          }}
          variant="outline"
        >
          Retry cart
        </Button>
      </div>
    );
  } else if (!cart || cart.items.length === 0) {
    content = (
      <div className="grid gap-6">
        <EmptyState
          title="Your cart is empty"
          description="Add products to your cart before starting checkout."
        />
        <Link
          href="/products"
          className="justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Browse products
        </Link>
      </div>
    );
  } else {
    const subtotalAmount =
      couponPreview?.subtotal_amount ?? cart.total_amount;
    const discountAmount = couponPreview?.discount_amount ?? "0.00";
    const deliveryFee = couponPreview?.delivery_fee ?? cart.delivery_fee;
    const payableTotal =
      couponPreview?.total_amount ?? cart.estimated_total_amount;

    content = (
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="p-5 sm:p-7">
          <h2 className="text-xl font-semibold text-foreground">
            Review your items
          </h2>
          <ul className="mt-4 divide-y divide-border">
            {cart.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="break-words font-medium text-foreground">
                    {item.product_name}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    Quantity: {item.quantity} · Unit price:{" "}
                    {formatCartAmount(item.unit_price)}
                  </p>
                </div>
                <p className="shrink-0 font-medium text-foreground">
                  {formatCartAmount(item.line_total)}
                </p>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="grid gap-5 p-5 sm:p-7">
          <div>
            <h2 className="text-xl font-semibold text-foreground">
              Shipping details
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Enter the address for this order. The backend requires 10–1000
              characters.
            </p>
          </div>

          <form
            className="grid w-full min-w-0 gap-5"
            noValidate
            onSubmit={handleSubmit}
          >
            {submissionError ? (
              <ErrorState
                title={
                  submissionState === "ambiguous"
                    ? "Order status is unknown"
                    : "Order could not be placed"
                }
                message={submissionError}
              />
            ) : null}

            {submissionState === "ambiguous" ? (
              <Link
                href="/orders"
                className="text-sm font-semibold text-brand hover:text-brand-dark"
              >
                Check My Orders
              </Link>
            ) : null}

            <div className="grid min-w-0 gap-2">
              <label
                htmlFor="shipping-address"
                className="text-sm font-medium text-foreground"
              >
                Shipping address
              </label>
              <textarea
                id="shipping-address"
                aria-describedby={
                  addressError
                    ? "shipping-address-hint shipping-address-error"
                    : "shipping-address-hint"
                }
                aria-invalid={addressError ? true : undefined}
                autoComplete="shipping street-address"
                className={`min-h-32 w-full resize-y rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10 ${
                  addressError
                    ? "border-red-500 focus:border-red-500 focus:ring-red-500/10"
                    : ""
                }`}
                maxLength={1000}
                onChange={(event) => {
                  setShippingAddress(event.target.value);
                  setAddressError(null);
                }}
                placeholder="Street, city, state, postal code"
                required
                rows={4}
                value={shippingAddress}
              />
              <p id="shipping-address-hint" className="text-xs text-muted">
                {shippingAddress.trim().length}/1000 characters; minimum 10.
              </p>
              {addressError ? (
                <p
                  id="shipping-address-error"
                  role="alert"
                  className="text-sm text-red-700"
                >
                  {addressError}
                </p>
              ) : null}
            </div>

            <section
              aria-labelledby="coupon-heading"
              className="grid min-w-0 gap-3 border-t border-border pt-5"
            >
              <h3
                id="coupon-heading"
                className="min-w-0 font-semibold text-foreground"
              >
                Offers and coupons
              </h3>
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                <label className="sr-only" htmlFor="coupon-code">
                  Coupon code
                </label>
                <input
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10"
                  id="coupon-code"
                  maxLength={32}
                  onChange={(event) => {
                    setCouponCode(event.target.value);
                    setCouponPreview(null);
                    setCouponError(null);
                  }}
                  placeholder="Enter coupon code"
                  value={couponCode}
                />
                {couponPreview ? (
                  <Button
                    disabled={submissionState === "submitting"}
                    onClick={() => {
                      setCouponPreview(null);
                      setCouponCode("");
                      setCouponError(null);
                    }}
                    type="button"
                    variant="outline"
                  >
                    Remove
                  </Button>
                ) : (
                  <Button
                    disabled={couponPending || submissionState === "submitting"}
                    onClick={() => void handleApplyCoupon()}
                    type="button"
                    variant="outline"
                  >
                    {couponPending ? "Checking..." : "Apply"}
                  </Button>
                )}
              </div>
              {couponError ? (
                <p className="text-sm text-red-700" role="alert">
                  {couponError}
                </p>
              ) : null}
              {couponPreview ? (
                <p className="text-sm font-medium text-brand" role="status">
                  {couponPreview.code} applied. Sarvify will revalidate the
                  discount when you place the order.
                </p>
              ) : null}
            </section>

            <div className="flex items-center justify-between gap-4 border-t border-border pt-5">
              <span className="text-sm text-muted">Merchandise subtotal</span>
              <span className="font-medium text-foreground">
                {formatCartAmount(subtotalAmount)}
              </span>
            </div>
            {couponPreview ? (
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-muted">
                  Coupon discount ({couponPreview.code})
                </span>
                <span className="font-medium text-brand">
                  −{formatCartAmount(discountAmount)}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm text-muted">Delivery</span>
              <span className="font-medium text-foreground">
                {Number(deliveryFee) === 0
                  ? "Free"
                  : formatCartAmount(deliveryFee)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
              <span className="font-semibold text-foreground">
                Payable total
              </span>
              <span className="text-xl font-semibold text-foreground">
                {formatCartAmount(payableTotal)}
              </span>
            </div>
            <p className="text-xs leading-5 text-muted">
              All prices are inclusive of applicable taxes. Standard delivery
              is ₹49 when the merchandise subtotal before coupons is under ₹499,
              and free at ₹499 and above. Coupons apply to merchandise only.
              The backend recalculates the final amount when you place the order.
            </p>
            <p className="text-xs leading-5 text-muted">
              By continuing, you agree to our{" "}
              <Link
                className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
                href="/terms"
              >
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link
                className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
                href="/privacy"
              >
                Privacy Policy
              </Link>
              . Review our{" "}
              <Link
                className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
                href="/shipping"
              >
                Shipping &amp; Delivery
              </Link>{" "}
              and{" "}
              <Link
                className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
                href="/returns-policy"
              >
                Returns, Refunds &amp; Payments
              </Link>
              .
            </p>
            <Button
              className="w-full"
              disabled={
                isMutating ||
                couponPending ||
                submissionState === "submitting" ||
                submissionState === "ambiguous" ||
                submissionState === "created"
              }
              type="submit"
              variant="conversion"
            >
              {submissionState === "submitting"
                ? "Placing order..."
                : "Place order"}
            </Button>
          </form>

          <Link
            href="/cart"
            className="text-center text-sm font-semibold text-brand hover:text-brand-dark"
          >
            Back to cart
          </Link>
        </Card>
      </div>
    );
  }

  return (
      <main className="flex-1 py-12 sm:py-16">
        <Container>
          <div className="mb-9 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Customer checkout
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Review and place your order
            </h1>
            <p className="mt-4 leading-7 text-muted">
              Your order total and item prices are confirmed by the backend.
            </p>
          </div>
          {content}
        </Container>
      </main>
  );
}
