"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { CancelOrderButton } from "@/components/orders/cancel-order-button";
import { OrderSummary } from "@/components/orders/order-summary";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  getMyOrders,
  getOrderApiErrorMessage,
} from "@/lib/api/orders";
import {
  getCurrentPathWithQuery,
  getLoginPath,
} from "@/lib/auth/redirects";
import { ApiError } from "@/lib/api/client";
import type { OrderResponse } from "@/types/order";

type OrderHistoryState =
  | { customerId: number | null; status: "loading" }
  | { customerId: number; status: "loaded"; orders: OrderResponse[] }
  | { customerId: number; status: "error"; message: string };

type OrdersTab = "active" | "cancelled";

export default function OrdersPage() {
  const {
    sessionActive,
    sessionMessage,
    signOut,
    status: authStatus,
    user,
  } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<OrderHistoryState>({
    customerId: null,
    status: "loading",
  });
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedTab, setSelectedTab] = useState<OrdersTab>("active");
  const [cancellationNotice, setCancellationNotice] = useState<string | null>(
    null,
  );
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const cancelledTabRef = useRef<HTMLButtonElement>(null);
  const refreshSequenceRef = useRef(0);

  const refreshOrders = useCallback(async (cancelledOrder?: OrderResponse) => {
    if (!sessionActive || user?.role !== "customer") {
      throw new Error("An authenticated customer session is required.");
    }

    const requestSequence = ++refreshSequenceRef.current;

    if (cancelledOrder) {
      setState((currentState) => {
        if (
          currentState.customerId !== user.id ||
          currentState.status !== "loaded"
        ) {
          return currentState;
        }

        return {
          ...currentState,
          orders: currentState.orders.map((order) =>
            order.id === cancelledOrder.id ? cancelledOrder : order,
          ),
        };
      });
    }

    const orders = await getMyOrders(sessionActive);
    if (requestSequence !== refreshSequenceRef.current) {
      return;
    }

    setState({
      customerId: user.id,
      status: "loaded",
      orders,
    });
    if (
      cancelledOrder?.status === "cancelled" &&
      orders.some(
        (order) =>
          order.id === cancelledOrder.id && order.status === "cancelled",
      )
    ) {
      setSelectedTab("cancelled");
      setCancellationNotice(
        `Order #${cancelledOrder.id} was cancelled successfully.`,
      );
    }
  }, [sessionActive, user]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let nextTab: OrdersTab | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextTab = selectedTab === "active" ? "cancelled" : "active";
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextTab = selectedTab === "active" ? "cancelled" : "active";
    } else if (event.key === "Home") {
      nextTab = "active";
    } else if (event.key === "End") {
      nextTab = "cancelled";
    }

    if (!nextTab) {
      return;
    }

    event.preventDefault();
    setSelectedTab(nextTab);
    if (nextTab === "active") {
      activeTabRef.current?.focus();
    } else {
      cancelledTabRef.current?.focus();
    }
  }

  useEffect(() => {
    if (authStatus === "unauthenticated") {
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
    const requestSequence = ++refreshSequenceRef.current;
    void getMyOrders(sessionActive, controller.signal)
      .then((orders) => {
        if (
          !controller.signal.aborted &&
          requestSequence === refreshSequenceRef.current
        ) {
          setState({
            customerId: requestCustomerId,
            status: "loaded",
            orders,
          });
        }
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          requestSequence !== refreshSequenceRef.current
        ) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          signOut();
          router.replace(getLoginPath(getCurrentPathWithQuery()));
          return;
        }
        setState({
          customerId: requestCustomerId,
          status: "error",
          message: getOrderApiErrorMessage(error),
        });
      });
    return () => controller.abort();
  }, [
    sessionActive,
    authStatus,
    reloadKey,
    router,
    signOut,
    user?.id,
    user?.role,
  ]);

  const currentState =
    state.customerId === (user?.id ?? null)
      ? state
      : { customerId: user?.id ?? null, status: "loading" as const };
  const loadedOrders =
    currentState.status === "loaded" ? currentState.orders : null;
  const activeOrderCount =
    loadedOrders?.filter((order) => order.status !== "cancelled").length ?? null;
  const cancelledOrderCount =
    loadedOrders?.filter((order) => order.status === "cancelled").length ?? null;

  let content;
  if (authStatus === "loading") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Restoring your customer session..." />
      </Card>
    );
  } else if (authStatus === "error") {
    content = (
      <ErrorState
        title="Your session could not be verified"
        message={
          sessionMessage ??
          "Check your connection, then sign in again to view your orders."
        }
      />
    );
  } else if (authStatus === "unauthenticated") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Redirecting to sign in..." />
      </Card>
    );
  } else if (user?.role !== "customer" || !sessionActive) {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Redirecting to sign in..." />
      </Card>
    );
  } else if (currentState.status === "loading") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator
          label={`Loading ${selectedTab} orders...`}
        />
      </Card>
    );
  } else if (currentState.status === "error") {
    content = (
      <div className="grid gap-5">
        <ErrorState
          title={`Your ${selectedTab} orders could not be loaded`}
          message={currentState.message}
        />
        <Button
          className="justify-self-start"
          onClick={() => {
            setState({
              customerId: user?.id ?? null,
              status: "loading",
            });
            setReloadKey((key) => key + 1);
          }}
          variant="outline"
        >
          Retry
        </Button>
      </div>
    );
  } else {
    const visibleOrders = currentState.orders.filter((order) =>
      selectedTab === "cancelled"
        ? order.status === "cancelled"
        : order.status !== "cancelled",
    );

    if (visibleOrders.length === 0) {
      content = (
        <div className="grid gap-6">
          <EmptyState
            title={
              selectedTab === "active"
                ? "No active orders"
                : "No cancelled orders"
            }
            description={
              selectedTab === "active"
                ? "Orders that have not been cancelled will appear here."
                : "Cancelled orders will appear here."
            }
          />
          {selectedTab === "active" ? (
            <Link
              href="/products"
              className="justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Browse products
            </Link>
          ) : null}
        </div>
      );
    } else {
      content = (
        <div className="grid gap-6">
          {visibleOrders.map((order) => (
            <OrderSummary key={order.id} order={order} showShippingAddress={false}>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Link
                  href={`/orders/${order.id}`}
                  aria-label={`View details for order ${order.id}`}
                  className="inline-flex min-h-11 items-center justify-center self-start rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  View details
                </Link>
                <CancelOrderButton
                  order={order}
                  onRefreshOrder={refreshOrders}
                />
              </div>
            </OrderSummary>
          ))}
        </div>
      );
    }
  }

  const showOrdersTabs =
    authStatus === "authenticated" &&
    user?.role === "customer" &&
    Boolean(sessionActive);

  return (
      <main className="flex-1 py-12 sm:py-16">
        <Container className="max-w-4xl">
          <div className="mb-9 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Your account
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              My Orders
            </h1>
            <p className="mt-4 leading-7 text-muted">
              Your order history, with status and item details returned by Sarvify.
            </p>
          </div>
          {cancellationNotice ? (
            <p
              className="mb-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              role="status"
            >
              {cancellationNotice}
            </p>
          ) : null}
          {showOrdersTabs ? (
            <div className="grid gap-5">
              <div
                aria-label="Order status"
                className="flex w-full max-w-xl gap-2 rounded-2xl bg-soft p-2 sm:w-auto"
                role="tablist"
              >
                <button
                  ref={activeTabRef}
                  id="active-orders-tab"
                  aria-controls="orders-panel"
                  aria-selected={selectedTab === "active"}
                  className={`min-h-11 flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:flex-none ${
                    selectedTab === "active"
                      ? "bg-brand text-white"
                      : "text-foreground hover:bg-background"
                  }`}
                  onClick={() => setSelectedTab("active")}
                  onKeyDown={handleTabKeyDown}
                  role="tab"
                  tabIndex={selectedTab === "active" ? 0 : -1}
                  type="button"
                >
                  Active Orders
                  {activeOrderCount !== null
                    ? ` (${activeOrderCount})`
                    : ""}
                </button>
                <button
                  ref={cancelledTabRef}
                  id="cancelled-orders-tab"
                  aria-controls="orders-panel"
                  aria-selected={selectedTab === "cancelled"}
                  className={`min-h-11 flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:flex-none ${
                    selectedTab === "cancelled"
                      ? "bg-brand text-white"
                      : "text-foreground hover:bg-background"
                  }`}
                  onClick={() => setSelectedTab("cancelled")}
                  onKeyDown={handleTabKeyDown}
                  role="tab"
                  tabIndex={selectedTab === "cancelled" ? 0 : -1}
                  type="button"
                >
                  Cancelled Orders
                  {cancelledOrderCount !== null
                    ? ` (${cancelledOrderCount})`
                    : ""}
                </button>
              </div>
              <section
                id="orders-panel"
                aria-labelledby={`${selectedTab}-orders-tab`}
                className="grid gap-5"
                role="tabpanel"
                tabIndex={0}
              >
                {content}
              </section>
            </div>
          ) : (
            content
          )}
        </Container>
      </main>
  );
}
