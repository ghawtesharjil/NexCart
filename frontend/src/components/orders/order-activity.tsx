"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import {
  getOrderTracking,
} from "@/lib/api/orders";
import {
  createReturnRequest,
  getMyReturnRequests,
} from "@/lib/api/returns";
import { formatOrderDate } from "@/components/orders/order-summary";
import type { OrderResponse } from "@/types/order";
import type { OrderTracking, ReturnRequest } from "@/types/phase6";

type ActivityData = {
  tracking: OrderTracking;
  returns: ReturnRequest[];
};

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") {
    return error.detail;
  }
  if (error instanceof TypeError) {
    return "Could not reach the order service. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "Order activity is unavailable.";
}

function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

export function OrderActivity({ order }: { order: OrderResponse }) {
  const { sessionActive, signOut, user } = useAuth();
  const [resource, setResource] = useState<{
    requestKey: string;
    data: ActivityData | null;
    status: "loading" | "ready" | "error";
    error: string | null;
  }>({
    requestKey: "",
    data: null,
    status: "loading",
    error: null,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [reason, setReason] = useState("Item damaged");
  const [details, setDetails] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const customerId = user?.role === "customer" ? user.id : null;
  const requestKey = `${customerId ?? "no-customer"}:${order.id}:${reloadVersion}`;
  const status =
    resource.requestKey === requestKey ? resource.status : "loading";
  const data = resource.requestKey === requestKey ? resource.data : null;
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
      getOrderTracking(sessionActive, order.id, controller.signal),
      getMyReturnRequests(sessionActive, controller.signal),
    ])
      .then(([tracking, allReturns]) => {
        if (active) {
          setResource({
            requestKey,
            status: "ready",
            error: null,
            data: {
              tracking,
              returns: allReturns.filter(
                (request) => request.order_id === order.id,
              ),
            },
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
          data: null,
          status: "error",
          error: getErrorMessage(cause),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    sessionActive,
    customerId,
    order.id,
    reloadVersion,
    requestKey,
    signOut,
  ]);

  async function submitReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionActive || customerId === null) {
      setActionError("An active customer session is required.");
      return;
    }
    if (details.trim().length < 10 || details.trim().length > 2000) {
      setActionError("Please enter details between 10 and 2000 characters.");
      return;
    }

    setActionPending(true);
    setActionError(null);
    try {
      const request = await createReturnRequest(sessionActive, {
        order_id: order.id,
        reason,
        details: details.trim(),
      });
      setResource((current) =>
        current.requestKey === requestKey && current.data
          ? {
              ...current,
              data: {
                ...current.data,
                returns: [request, ...current.data.returns],
              },
            }
          : current,
      );
      setDetails("");
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(getErrorMessage(cause));
      }
    } finally {
      setActionPending(false);
    }
  }

  if (status === "loading") {
    return (
      <Card className="p-5 sm:p-7">
        <LoadingIndicator label="Loading order status and return details..." />
      </Card>
    );
  }

  if (status === "error" || !data) {
    return (
      <Card className="grid gap-4 p-5 sm:p-7">
        <ErrorState
          title="Order activity could not be loaded"
          message={error ?? "Try again in a moment."}
        />
        <Button className="justify-self-start" onClick={reload} variant="outline">
          Retry
        </Button>
      </Card>
    );
  }

  const existingRequest = data.returns[0] ?? null;
  const events = [...data.tracking.events].sort(
    (left, right) =>
      new Date(left.created_at).getTime() - new Date(right.created_at).getTime(),
  );

  return (
    <div className="grid gap-5">
      <Card className="grid gap-5 p-5 sm:p-7">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            Order status
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Updates show Sarvify&apos;s internal fulfillment stages. They do
            not provide live carrier tracking or a delivery ETA.
          </p>
          <p className="mt-1 text-sm text-muted">
            Current status:{" "}
            <span className="font-semibold capitalize text-foreground">
              {statusLabel(data.tracking.current_status)}
            </span>
            {data.tracking.delivered_at
              ? ` · Delivered ${formatOrderDate(data.tracking.delivered_at)}`
              : ""}
          </p>
        </div>
        {events.length > 0 ? (
          <ol className="grid gap-4 border-l border-border pl-4">
            {events.map((event) => (
              <li className="relative grid gap-1" key={event.id}>
                <span
                  aria-hidden="true"
                  className="absolute -left-[1.32rem] top-1.5 h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-surface"
                />
                <p className="font-medium capitalize text-foreground">
                  {statusLabel(event.new_status)}
                </p>
                <time
                  className="text-sm text-muted"
                  dateTime={event.created_at}
                >
                  {formatOrderDate(event.created_at)}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm leading-6 text-muted">
            The current status is shown above. Internal fulfillment history is
            not available for this order yet.
          </p>
        )}
      </Card>

      <Card className="grid gap-5 p-5 sm:p-7">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            Returns and refunds
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Return requests are available for eligible paid orders within seven
            calendar days of delivery. Requests require admin approval; approved
            returns are refunded through the original payment method.
          </p>
        </div>
        {existingRequest ? (
          <div className="grid gap-2 rounded-xl border border-border bg-soft/50 p-4">
            <p className="font-semibold capitalize text-foreground">
              {existingRequest.status === "rejected"
                ? "Previous request rejected"
                : `Request status: ${statusLabel(existingRequest.status)}`}
            </p>
            <p className="text-sm leading-6 text-foreground/80">
              {existingRequest.reason}: {existingRequest.details}
            </p>
            {existingRequest.rejection_reason ? (
              <p className="text-sm leading-6 text-muted">
                Admin response: {existingRequest.rejection_reason}
              </p>
            ) : null}
          </div>
        ) : null}
        {order.customer_can_request_return &&
        (!existingRequest || existingRequest.status === "rejected") ? (
          <form
            className="grid gap-4"
            onSubmit={(event) => void submitReturn(event)}
          >
            {existingRequest ? (
              <p className="text-sm leading-6 text-muted">
                You may submit another request while this order remains within
                the return window.
              </p>
            ) : null}
            <label className="grid gap-2 text-sm font-medium text-foreground">
              Reason
              <select
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                onChange={(event) => setReason(event.target.value)}
                value={reason}
              >
                <option>Item damaged</option>
                <option>Wrong item</option>
                <option>Quality issue</option>
                <option>Other</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm font-medium text-foreground">
              Details
              <textarea
                className="min-h-28 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm leading-6 text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                maxLength={2000}
                onChange={(event) => setDetails(event.target.value)}
                required
                value={details}
              />
            </label>
            {actionError ? (
              <p className="text-sm text-red-700" role="alert">
                {actionError}
              </p>
            ) : null}
            <Button
              className="justify-self-start"
              disabled={actionPending}
              type="submit"
            >
              {actionPending ? "Submitting request..." : "Request a return"}
            </Button>
          </form>
        ) : !existingRequest || existingRequest.status === "rejected" ? (
          <p className="text-sm text-muted">
            This order is not currently eligible for a return request.
          </p>
        ) : null}
      </Card>
    </div>
  );
}
