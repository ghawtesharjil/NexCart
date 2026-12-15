"use client";

import { useRef, useState } from "react";
import Script from "next/script";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { ApiError } from "@/lib/api/client";
import {
  createPaymentOrder,
  verifyPayment,
} from "@/lib/api/payments";
import { getOrderApiErrorMessage } from "@/lib/api/orders";
import type { OrderResponse } from "@/types/order";
import type { PaymentVerificationRequest } from "@/types/payment";

const RAZORPAY_CHECKOUT_SCRIPT_ID = "razorpay-checkout-script";
const RAZORPAY_CHECKOUT_SCRIPT_URL =
  "https://checkout.razorpay.com/v1/checkout.js";

interface RazorpayCheckoutOptions {
  key: string;
  name: string;
  description: string;
  amount: number;
  currency: string;
  order_id: string;
  handler: (response: PaymentVerificationRequest) => void;
  modal: {
    ondismiss: () => void;
  };
}

interface RazorpayPaymentFailureResponse {
  error?: {
    description?: string;
  };
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (
    event: "payment.failed",
    handler: (response: RazorpayPaymentFailureResponse) => void,
  ) => void;
}

interface RazorpayCheckoutConstructor {
  new (options: RazorpayCheckoutOptions): RazorpayCheckoutInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayCheckoutConstructor;
  }
}

type PaymentFlowState =
  | "idle"
  | "creating-order"
  | "opening-checkout"
  | "checkout-open"
  | "verifying"
  | "refreshing"
  | "confirmed"
  | "needs-refresh";

interface PayNowButtonProps {
  order: OrderResponse;
  onRefreshOrder: () => Promise<OrderResponse>;
  onPaymentConfirmed: () => void;
}

function getPaymentErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status >= 500) {
    return typeof error.detail === "string"
      ? error.detail
      : "The payment service is temporarily unavailable.";
  }

  if (error instanceof TypeError) {
    return "Could not reach the payment service. Check your connection.";
  }

  return getOrderApiErrorMessage(error);
}

export function PayNowButton({
  onPaymentConfirmed,
  onRefreshOrder,
  order,
}: PayNowButtonProps) {
  const { sessionActive, signOut, status, user } = useAuth();
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [flowState, setFlowState] = useState<PaymentFlowState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const requestInFlight = useRef(false);
  const checkoutCallbackHandled = useRef(false);

  const isAuthorizedCustomer =
    status === "authenticated" &&
    user?.role === "customer" &&
    user.is_active &&
    user.id === order.user_id &&
    sessionActive !== null;

  if (
    !isAuthorizedCustomer ||
    order.payment_status !== "pending" ||
    order.status === "cancelled"
  ) {
    return null;
  }

  async function refreshOrderStatus() {
    setFlowState("refreshing");
    setErrorMessage(null);
    setStatusMessage("Checking the latest payment status from Sarvify…");

    try {
      const latestOrder = await onRefreshOrder();
      if (latestOrder.payment_status === "paid") {
        setFlowState("confirmed");
        setStatusMessage(null);
        onPaymentConfirmed();
        return;
      }

      if (latestOrder.status === "cancelled") {
        setFlowState("needs-refresh");
        setErrorMessage("Cancelled orders cannot be paid.");
        return;
      }

      if (latestOrder.payment_status === "pending") {
        setFlowState("idle");
        setStatusMessage(
          "The backend still reports payment as pending. No payment success is confirmed.",
        );
        return;
      }

      setFlowState("needs-refresh");
      setErrorMessage(
        "The latest payment status could not be confirmed. Do not start another payment yet.",
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        signOut();
      }
      setFlowState("needs-refresh");
      setStatusMessage(null);
      setErrorMessage(
        `Could not refresh the order status. ${getPaymentErrorMessage(error)}`,
      );
    } finally {
      requestInFlight.current = false;
    }
  }

  async function handleVerification(
    payload: PaymentVerificationRequest,
  ) {
    setFlowState("verifying");
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (!sessionActive) {
        throw new Error("Your customer session is no longer available.");
      }

      const result = await verifyPayment(sessionActive, payload);
      if (result.payment_status !== "paid") {
        setFlowState("needs-refresh");
        setErrorMessage(
          "Sarvify did not confirm this payment as paid. Refresh the order status before attempting another payment.",
        );
        return;
      }

      setFlowState("confirmed");
      setStatusMessage(null);
      onPaymentConfirmed();

      try {
        const latestOrder = await onRefreshOrder();
        if (latestOrder.payment_status !== "paid") {
          setErrorMessage(
            "Payment verification succeeded, but the refreshed order does not show paid. Do not attempt another payment; refresh the page to check again.",
          );
        } else {
          setErrorMessage(null);
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          signOut();
        }
        setErrorMessage(
          "Payment was verified successfully, but order details could not be refreshed. Reload this page to see the latest payment status.",
        );
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        signOut();
      }
      setFlowState("needs-refresh");
      setErrorMessage(
        `${getPaymentErrorMessage(error)} Refresh this order's payment status before attempting another payment.`,
      );
    } finally {
      requestInFlight.current = false;
    }
  }

  async function handlePayNow() {
    if (
      requestInFlight.current ||
      flowState !== "idle" ||
      !scriptReady ||
      scriptFailed
    ) {
      return;
    }

    if (
      status !== "authenticated" ||
      user?.role !== "customer" ||
      user.id !== order.user_id ||
      !sessionActive
    ) {
      setErrorMessage("Sign in with the customer account that owns this order.");
      return;
    }

    requestInFlight.current = true;
    checkoutCallbackHandled.current = false;
    setErrorMessage(null);
    setStatusMessage(null);
    setFlowState("creating-order");

    try {
      const paymentOrder = await createPaymentOrder(sessionActive, order.id);
      let latestOrder: OrderResponse;
      try {
        latestOrder = await onRefreshOrder();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          signOut();
        }
        setFlowState("needs-refresh");
        setErrorMessage(
          `Payment setup was started, but the latest order status could not be refreshed. ${getPaymentErrorMessage(error)}`,
        );
        requestInFlight.current = false;
        return;
      }

      if (latestOrder.status === "cancelled") {
        setFlowState("needs-refresh");
        setErrorMessage("This order was cancelled and cannot be paid.");
        requestInFlight.current = false;
        return;
      }

      if (latestOrder.payment_status === "paid") {
        setFlowState("confirmed");
        setStatusMessage("Payment was confirmed by Sarvify.");
        onPaymentConfirmed();
        requestInFlight.current = false;
        return;
      }

      if (latestOrder.payment_status !== "pending") {
        setFlowState("needs-refresh");
        setErrorMessage(
          "The latest payment status is not pending. Refresh the order before continuing.",
        );
        requestInFlight.current = false;
        return;
      }

      if (
        !paymentOrder.razorpay_key_id.startsWith("rzp_test_") &&
        !paymentOrder.razorpay_key_id.startsWith("rzp_live_")
      ) {
        throw new Error(
          "Checkout was blocked because the backend returned an unsupported Razorpay key ID.",
        );
      }

      const Razorpay = window.Razorpay;
      if (!Razorpay) {
        throw new Error(
          "Razorpay Checkout did not finish loading. Refresh this page and try again.",
        );
      }

      const checkout = new Razorpay({
        key: paymentOrder.razorpay_key_id,
        name: "Sarvify",
        description: `Order #${order.id}`,
        amount: paymentOrder.amount,
        currency: paymentOrder.currency,
        order_id: paymentOrder.razorpay_order_id,
        handler: (response) => {
          if (checkoutCallbackHandled.current) {
            return;
          }
          checkoutCallbackHandled.current = true;

          if (
            response.razorpay_order_id !== paymentOrder.razorpay_order_id ||
            !response.razorpay_payment_id ||
            !response.razorpay_signature
          ) {
            setFlowState("needs-refresh");
            setErrorMessage(
              "Checkout did not return complete payment details. Refresh the order status before trying again.",
            );
            requestInFlight.current = false;
            return;
          }

          void handleVerification(response);
        },
        modal: {
          ondismiss: () => {
            if (checkoutCallbackHandled.current) {
              return;
            }
            checkoutCallbackHandled.current = true;
            void refreshOrderStatus();
          },
        },
      });

      checkout.on("payment.failed", () => {
        if (checkoutCallbackHandled.current) {
          return;
        }

        setErrorMessage(
          "This payment attempt was unsuccessful. Your order is still awaiting payment confirmation. You can retry in Checkout or close Checkout to refresh your order status.",
        );
        setStatusMessage(null);
        setFlowState("checkout-open");
      });

      setFlowState("opening-checkout");
      checkout.open();
      if (!checkoutCallbackHandled.current) {
        setFlowState("checkout-open");
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        signOut();
      }

      const requiresStatusRefresh =
        !(error instanceof ApiError) ||
        error.status >= 500 ||
        error.status === 409 ||
        (error.status === 400 && error.detail === "This order is already paid");

      setFlowState(requiresStatusRefresh ? "needs-refresh" : "idle");
      setErrorMessage(
        requiresStatusRefresh
          ? `${getPaymentErrorMessage(error)} Refresh this order's status before trying again.`
          : getPaymentErrorMessage(error),
      );
      requestInFlight.current = false;
    }
  }

  const isBusy =
    flowState === "creating-order" ||
    flowState === "opening-checkout" ||
    flowState === "checkout-open" ||
    flowState === "verifying" ||
    flowState === "refreshing";

  let buttonLabel = "Pay Now";
  if (flowState === "creating-order") {
    buttonLabel = "Preparing payment…";
  } else if (flowState === "opening-checkout") {
    buttonLabel = "Opening secure checkout…";
  } else if (flowState === "checkout-open") {
    buttonLabel = "Complete payment in secure checkout…";
  } else if (flowState === "verifying") {
    buttonLabel = "Verifying payment…";
  } else if (flowState === "refreshing") {
    buttonLabel = "Refreshing payment status…";
  } else if (flowState === "needs-refresh") {
    buttonLabel = "Refresh payment status";
  }

  return (
    <div className="grid gap-4">
      <Script
        id={RAZORPAY_CHECKOUT_SCRIPT_ID}
        src={RAZORPAY_CHECKOUT_SCRIPT_URL}
        strategy="afterInteractive"
        onReady={() => {
          if (typeof window.Razorpay === "function") {
            setScriptReady(true);
          } else {
            setScriptFailed(true);
          }
        }}
        onError={() => setScriptFailed(true)}
      />

      {scriptFailed ? (
        <ErrorState
          title="Secure checkout could not load"
          message="Razorpay Checkout failed to load. Check your connection and refresh this page to try again."
        />
      ) : null}
      {errorMessage ? (
        <ErrorState title="Payment needs attention" message={errorMessage} />
      ) : null}
      {statusMessage ? (
        <p
          role="status"
          className="rounded-xl border border-brand/20 bg-soft px-4 py-3 text-sm leading-6 text-foreground"
        >
          {statusMessage}
        </p>
      ) : null}

      {flowState !== "confirmed" ? (
        <Button
          className="justify-self-start"
          disabled={
            isBusy ||
            (flowState === "needs-refresh"
              ? false
              : scriptFailed || !scriptReady || flowState !== "idle")
          }
          onClick={
            flowState === "needs-refresh"
              ? () => {
                  if (requestInFlight.current) {
                    return;
                  }
                  requestInFlight.current = true;
                  void refreshOrderStatus();
                }
              : () => void handlePayNow()
          }
        >
          {buttonLabel}
        </Button>
      ) : null}
    </div>
  );
}
