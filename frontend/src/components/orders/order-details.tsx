"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { CancelOrderButton } from "@/components/orders/cancel-order-button";
import { useOrderSession } from "@/components/orders/order-session-provider";
import { OrderSummary } from "@/components/orders/order-summary";
import { OrderActivity } from "@/components/orders/order-activity";
import { PayNowButton } from "@/components/orders/pay-now-button";
import { ReorderOrderButton } from "@/components/orders/reorder-order-button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import {
  getOrderApiErrorMessage,
  getOrderById,
} from "@/lib/api/orders";
import {
  getCurrentPathWithQuery,
  getLoginPath,
} from "@/lib/auth/redirects";
import type { OrderResponse } from "@/types/order";

type OrderDetailsState =
  | { orderId: string; customerId: number | null; status: "loading" }
  | {
      orderId: string;
      customerId: number;
      status: "loaded";
      order: OrderResponse;
    }
  | { orderId: string; customerId: number; status: "not-found" }
  | {
      orderId: string;
      customerId: number;
      status: "error";
      message: string;
    };

function isValidOrderId(orderId: string): boolean {
  if (!/^[1-9]\d*$/.test(orderId)) {
    return false;
  }

  const parsedId = Number(orderId);
  return Number.isSafeInteger(parsedId) && parsedId > 0;
}

export function OrderDetails({ orderId }: { orderId: string }) {
  const {
    sessionActive,
    sessionMessage,
    signOut,
    status: authStatus,
    user,
  } = useAuth();
  const router = useRouter();
  const { hasRecentOrderAcknowledgement, recentOrder } = useOrderSession();
  const parsedId = isValidOrderId(orderId) ? Number(orderId) : null;
  const fallbackOrder =
    recentOrder?.order.id === parsedId ? recentOrder.order : null;
  const hasUnauthenticatedAcknowledgement =
    authStatus === "unauthenticated" &&
    parsedId !== null &&
    hasRecentOrderAcknowledgement(parsedId);
  const [state, setState] = useState<OrderDetailsState>({
    orderId,
    customerId: null,
    status: "loading",
  });
  const [paymentConfirmedOrderId, setPaymentConfirmedOrderId] = useState<
    number | null
  >(null);
  const orderRequestSequence = useRef(0);

  const markPaymentConfirmed = useCallback(() => {
    if (parsedId !== null) {
      setPaymentConfirmedOrderId(parsedId);
    }
  }, [parsedId]);

  const refreshOrder = useCallback(async (cancelledOrder?: OrderResponse) => {
    if (
      authStatus !== "authenticated" ||
      user?.role !== "customer" ||
      !sessionActive ||
      parsedId === null
    ) {
      throw new Error("An authenticated customer session is required.");
    }

    const customerId = user.id;
    if (cancelledOrder) {
      setState({
        orderId,
        customerId,
        status: "loaded",
        order: cancelledOrder,
      });
    }
    const requestSequence = ++orderRequestSequence.current;
    const refreshedOrder = await getOrderById(sessionActive, parsedId);

    if (refreshedOrder.user_id !== customerId) {
      throw new Error("The returned order does not belong to this customer.");
    }
    if (requestSequence !== orderRequestSequence.current) {
      throw new Error("The order status refresh was superseded.");
    }

    setState({
      orderId,
      customerId,
      status: "loaded",
      order: refreshedOrder,
    });
    return refreshedOrder;
  }, [
    sessionActive,
    authStatus,
    orderId,
    parsedId,
    user,
  ]);

  useEffect(() => {
    if (!isValidOrderId(orderId) || parsedId === null) {
      return;
    }
    if (authStatus === "unauthenticated" && !hasUnauthenticatedAcknowledgement) {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
      return;
    }
    if (
      authStatus === "authenticated" &&
      (user?.role !== "customer" || !sessionActive)
    ) {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
      return;
    }
    if (
      authStatus !== "authenticated" ||
      user?.role !== "customer" ||
      !sessionActive
    ) {
      return;
    }

    const controller = new AbortController();
    const requestCustomerId = user.id;
    const requestSequence = ++orderRequestSequence.current;
    let active = true;
    void getOrderById(sessionActive, parsedId, controller.signal)
      .then((order) => {
        if (active && requestSequence === orderRequestSequence.current) {
          setState({
            orderId,
            customerId: requestCustomerId,
            status: "loaded",
            order,
          });
        }
      })
      .catch((error: unknown) => {
        if (
          !active ||
          controller.signal.aborted ||
          requestSequence !== orderRequestSequence.current
        ) {
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          setState({
            orderId,
            customerId: requestCustomerId,
            status: "not-found",
          });
          return;
        }

        if (error instanceof ApiError && error.status === 401) {
          signOut();
          return;
        }

        setState({
          orderId,
          customerId: requestCustomerId,
          status: "error",
          message: getOrderApiErrorMessage(error),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    sessionActive,
    authStatus,
    hasUnauthenticatedAcknowledgement,
    orderId,
    parsedId,
    router,
    signOut,
    user?.id,
    user?.role,
  ]);

  const currentCustomerId =
    authStatus === "authenticated" && user?.role === "customer"
      ? user.id
      : fallbackOrder
        ? recentOrder?.customerId ?? null
        : null;
  const stateMatchesCurrentCustomer =
    state.orderId === orderId && state.customerId === currentCustomerId;
  const displayOrder =
    stateMatchesCurrentCustomer && state.status === "loaded"
      ? state.order
      : fallbackOrder;
  const displayNotice =
    stateMatchesCurrentCustomer &&
    state.status === "error" &&
    fallbackOrder !== null
      ? "The latest order details could not be loaded. Showing the confirmation returned when you placed the order."
      : undefined;

  let content;
  if (!isValidOrderId(orderId)) {
    content = (
      <EmptyState
        title="Order not found"
        description="The order link is invalid."
      />
    );
  } else if (
    stateMatchesCurrentCustomer &&
    state.status === "not-found"
  ) {
    content = (
      <div className="grid gap-6">
        <EmptyState
          title="Order not found"
          description="This order may not exist or may not be available to your account."
        />
        <Link
          href="/orders"
          className="justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Go to My Orders
        </Link>
      </div>
    );
  } else if (
    stateMatchesCurrentCustomer &&
    state.status === "error" &&
    !fallbackOrder
  ) {
    content = (
      <div className="grid gap-6">
        <ErrorState title="Order could not be loaded" message={state.message} />
        <Link
          href="/orders"
          className="justify-self-start text-sm font-semibold text-brand hover:text-brand-dark"
        >
          Go to My Orders
        </Link>
      </div>
    );
  } else if (
    authStatus === "unauthenticated" &&
    hasUnauthenticatedAcknowledgement
  ) {
    content = (
      <div
        role="status"
        className="grid gap-4 rounded-2xl border border-brand/20 bg-soft p-6"
      >
        <div>
          <h2 className="font-semibold text-foreground">
            Order submitted successfully
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Sign in again to view your order details.
          </p>
        </div>
        <Link
          href={getLoginPath(`/orders/${orderId}`)}
          className="inline-flex min-h-11 items-center justify-center justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Sign in
        </Link>
      </div>
    );
  } else if (displayOrder) {
    content = (
      <div className="grid gap-6">
        {paymentConfirmedOrderId === displayOrder.id &&
        authStatus === "authenticated" &&
        user?.role === "customer" &&
        user.id === displayOrder.user_id ? (
          <p
            role="status"
            className="rounded-xl border border-brand/20 bg-soft px-4 py-3 text-sm leading-6 text-foreground"
          >
            Payment was confirmed by Sarvify.
          </p>
        ) : null}
        {(!stateMatchesCurrentCustomer || state.status === "loading") &&
        !displayNotice ? (
          <p role="status" className="text-sm text-muted">
            Loading the latest order details…
          </p>
        ) : null}
        {displayNotice ? (
          <div
            role="status"
            className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950"
          >
            {displayNotice}
          </div>
        ) : null}
        {recentOrder?.order.id === displayOrder.id &&
        recentOrder.cartRefreshFailed ? (
          <div
            role="status"
            className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950"
          >
            Your order was created, but the cart could not be refreshed. The
            order is confirmed; no second order was submitted.
          </div>
        ) : null}
        <OrderSummary order={displayOrder}>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/orders"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              My Orders
            </Link>
            <Link
              href="/products"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-5 py-3 text-sm font-semibold text-foreground hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Continue shopping
            </Link>
            {stateMatchesCurrentCustomer &&
            state.status === "loaded" &&
            authStatus === "authenticated" &&
            user?.role === "customer" &&
            user.is_active &&
            displayOrder.user_id === user.id &&
            displayOrder.status === "cancelled" ? (
              <ReorderOrderButton order={displayOrder} />
            ) : null}
            <CancelOrderButton
              order={displayOrder}
              onRefreshOrder={refreshOrder}
            />
          </div>
          {authStatus === "authenticated" &&
          user?.role === "customer" &&
          user.is_active &&
          displayOrder.user_id === user.id &&
          displayOrder.payment_status === "pending" &&
          displayOrder.status !== "cancelled" ? (
            <PayNowButton
              order={displayOrder}
              onRefreshOrder={refreshOrder}
              onPaymentConfirmed={markPaymentConfirmed}
            />
          ) : null}
        </OrderSummary>
        {stateMatchesCurrentCustomer &&
        state.status === "loaded" &&
        authStatus === "authenticated" &&
        user?.role === "customer" &&
        user.id === displayOrder.user_id ? (
          <OrderActivity order={displayOrder} />
        ) : null}
        {authStatus !== "authenticated" ? (
          <Link
            href={getLoginPath(`/orders/${orderId}`)}
            className="text-sm font-semibold text-brand hover:text-brand-dark"
          >
            Sign in to view the latest order details
          </Link>
        ) : null}
      </div>
    );
  } else if (authStatus === "error") {
    content = (
      <ErrorState
        title="Your session could not be verified"
        message={
          sessionMessage ??
          "Check your connection, then sign in again to view this order."
        }
      />
    );
  } else if (authStatus === "unauthenticated") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Redirecting to sign in..." />
      </Card>
    );
  } else {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Loading order details..." />
      </Card>
    );
  }

  return (
    <div>
      <div className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
          Order confirmation
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
          Order details
        </h1>
      </div>
      {content}
    </div>
  );
}
