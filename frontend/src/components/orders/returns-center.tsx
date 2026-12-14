"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import { getMyOrders } from "@/lib/api/orders";
import { getMyReturnRequests } from "@/lib/api/returns";
import { formatOrderDate } from "@/components/orders/order-summary";
import { formatCartAmount } from "@/lib/format-cart-amount";
import type { OrderResponse } from "@/types/order";
import type { ReturnRequest } from "@/types/phase6";

function messageFor(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") {
    return error.detail;
  }
  if (error instanceof TypeError) {
    return "Could not reach your account services. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "Return information is unavailable.";
}

export function ReturnsCenter() {
  const { sessionActive, signOut, user } = useAuth();
  const [resource, setResource] = useState<{
    requestKey: string;
    orders: OrderResponse[];
    requests: ReturnRequest[];
    status: "loading" | "ready" | "error";
    error: string | null;
  }>({
    requestKey: "",
    orders: [],
    requests: [],
    status: "loading",
    error: null,
  });
  const [reloadVersion, setReloadVersion] = useState(0);
  const customerId = user?.role === "customer" ? user.id : null;
  const requestKey = `${customerId ?? "no-customer"}:${reloadVersion}`;
  const status =
    resource.requestKey === requestKey ? resource.status : "loading";
  const orders = resource.requestKey === requestKey ? resource.orders : [];
  const requests = resource.requestKey === requestKey ? resource.requests : [];
  const error = resource.requestKey === requestKey ? resource.error : null;

  const reload = useCallback(() => {
    setReloadVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (!sessionActive || customerId === null) {
      return;
    }

    const controller = new AbortController();
    let active = true;
    void Promise.all([
      getMyOrders(sessionActive, controller.signal),
      getMyReturnRequests(sessionActive, controller.signal),
    ])
      .then(([customerOrders, customerReturns]) => {
        if (active) {
          setResource({
            requestKey,
            orders: customerOrders,
            requests: customerReturns,
            status: "ready",
            error: null,
          });
        }
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          signOut();
          return;
        }
        setResource({
          requestKey,
          orders: [],
          requests: [],
          status: "error",
          error: messageFor(cause),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionActive, customerId, reloadVersion, requestKey, signOut]);

  if (status === "loading") {
    return <LoadingIndicator label="Loading your orders and return requests..." />;
  }
  if (status === "error") {
    return (
      <div className="grid gap-4">
        <ErrorState
          title="Returns could not be loaded"
          message={error ?? "Try again in a moment."}
        />
        <Button className="justify-self-start" onClick={reload} variant="outline">
          Retry
        </Button>
      </div>
    );
  }

  const requestsByOrder = new Map<number, ReturnRequest>();
  for (const request of requests) {
    if (!requestsByOrder.has(request.order_id)) {
      requestsByOrder.set(request.order_id, request);
    }
  }
  const relevantOrders = orders.filter(
    (order) => order.customer_can_request_return || requestsByOrder.has(order.id),
  );

  if (relevantOrders.length === 0) {
    return (
      <EmptyState
        title="No return requests"
        description="Eligible paid and delivered orders will appear here. Return requests must be made within seven calendar days of delivery."
      />
    );
  }

  return (
    <ul className="grid gap-4">
      {relevantOrders.map((order) => {
        const request = requestsByOrder.get(order.id);
        return (
          <li key={order.id}>
            <Card className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6">
              <div className="min-w-0">
                <h2 className="font-semibold text-foreground">
                  Order #{order.id}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Placed {formatOrderDate(order.created_at)} ·{" "}
                  {formatCartAmount(order.total_amount)}
                </p>
                {request ? (
                  <p className="mt-3 text-sm text-foreground">
                    Request status:{" "}
                    <span className="font-semibold capitalize">
                      {request.status.replace(/_/g, " ")}
                    </span>
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-muted">
                    This order is eligible for a return request.
                  </p>
                )}
              </div>
              <Link
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                href={`/orders/${order.id}`}
              >
                {request ? "View request" : "Request return"}
              </Link>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
