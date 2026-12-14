"use client";

import { useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { ApiError } from "@/lib/api/client";
import { cancelOrder, getOrderApiErrorMessage } from "@/lib/api/orders";
import type { OrderResponse } from "@/types/order";

interface CancelOrderButtonProps {
  order: OrderResponse;
  onRefreshOrder: (cancelledOrder?: OrderResponse) => Promise<unknown>;
}

export function CancelOrderButton({
  onRefreshOrder,
  order,
}: CancelOrderButtonProps) {
  const { sessionActive, signOut, status, user } = useAuth();
  const [isCancelling, setIsCancelling] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const requestInFlight = useRef(false);

  const canCancel = order.customer_can_cancel;
  const hasUnresolvedPaymentSession =
    order.status === "pending" &&
    order.payment_status === "pending" &&
    order.has_payment_session;
  const unavailableMessage =
    order.payment_status === "paid"
      ? "This order has already been paid and cannot be cancelled."
      : hasUnresolvedPaymentSession
        ? "Cancellation is unavailable because a Razorpay checkout session exists. While that session may still accept payment, cancelling locally could leave a captured payment without an active order."
        : null;

  if (
    status !== "authenticated" ||
    user?.role !== "customer" ||
    !user.is_active ||
    user.id !== order.user_id ||
    !sessionActive
  ) {
    return null;
  }

  if (!canCancel && !isCancelling && !errorMessage && !unavailableMessage) {
    return null;
  }

  const customerAccessToken = sessionActive;

  async function handleCancelOrder() {
    if (
      requestInFlight.current ||
      !window.confirm(
        "Are you sure you want to cancel this order? This action cannot be undone.",
      )
    ) {
      return;
    }

    requestInFlight.current = true;
    setIsCancelling(true);
    setErrorMessage(null);

    try {
      const cancelledOrder = await cancelOrder(customerAccessToken, order.id);
      try {
        await onRefreshOrder(cancelledOrder);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          signOut();
        }
        setErrorMessage(
          `Order was cancelled, but the latest order details could not be refreshed. ${getOrderApiErrorMessage(error)}`,
        );
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        signOut();
      }

      if (error instanceof ApiError && error.status === 409) {
        try {
          await onRefreshOrder();
        } catch (refreshError) {
          setErrorMessage(
            `${getOrderApiErrorMessage(error)} The latest cancellation eligibility could not be refreshed. ${getOrderApiErrorMessage(refreshError)}`,
          );
          return;
        }
      }

      setErrorMessage(getOrderApiErrorMessage(error));
    } finally {
      requestInFlight.current = false;
      setIsCancelling(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-3">
      {unavailableMessage ? (
        <p
          role="status"
          className="max-w-prose rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950"
        >
          {unavailableMessage}
        </p>
      ) : null}
      {errorMessage ? (
        <ErrorState title="Order cancellation needs attention" message={errorMessage} />
      ) : null}
      {canCancel ? (
        <Button
          className="border-red-300 text-red-700 hover:border-red-400 hover:bg-red-50"
          disabled={isCancelling}
          onClick={() => void handleCancelOrder()}
          variant="outline"
          aria-busy={isCancelling}
        >
          {isCancelling ? "Cancelling order…" : "Cancel Order"}
        </Button>
      ) : isCancelling ? (
        <p role="status" className="text-sm text-muted">
          Refreshing order details…
        </p>
      ) : null}
    </div>
  );
}
