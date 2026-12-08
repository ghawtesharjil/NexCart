"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { useNotifications } from "@/components/notifications/notification-provider";
import { formatOrderDate } from "@/components/orders/order-summary";
import { ApiError } from "@/lib/api/client";

function messageFor(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") {
    return error.detail;
  }
  if (error instanceof TypeError) {
    return "Could not reach notifications. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "The action could not be completed.";
}

export function NotificationCenter() {
  const {
    error,
    items,
    loadMore,
    markAllRead,
    markRead,
    nextCursor,
    refresh,
    status,
    unreadCount,
  } = useNotifications();
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);

  async function performAction(action: () => Promise<void>) {
    setActionPending(true);
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(messageFor(error));
    } finally {
      setActionPending(false);
    }
  }

  if (status === "loading" || status === "idle") {
    return <LoadingIndicator label="Loading notifications..." />;
  }

  if (status === "error") {
    return (
      <div className="grid gap-4">
        <ErrorState
          title="Notifications could not be loaded"
          message={error ?? "Try again in a moment."}
        />
        <Button className="justify-self-start" onClick={refresh} variant="outline">
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted">
          {unreadCount === 0
            ? "You are all caught up."
            : `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}`}
        </p>
        {unreadCount > 0 ? (
          <Button
            className="min-h-9 px-3 py-2 text-xs"
            disabled={actionPending}
            onClick={() => void performAction(markAllRead)}
            variant="outline"
          >
            {actionPending ? "Updating..." : "Mark all as read"}
          </Button>
        ) : null}
      </div>
      {actionError ? (
        <p className="text-sm text-red-700" role="alert">
          {actionError}
        </p>
      ) : null}
      {items.length === 0 ? (
        <EmptyState
          title="No notifications yet"
          description="Order and return updates will appear here."
        />
      ) : (
        <ul className="grid gap-3">
          {items.map((item) => (
            <li key={item.id}>
              <Card
                className={`grid gap-3 p-5 ${
                  item.read_at ? "" : "border-brand/40 bg-soft/40"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-foreground">
                      {item.title}
                    </h2>
                    <p className="mt-1 text-sm leading-6 text-muted">
                      {item.body}
                    </p>
                    <p className="mt-2 text-xs text-muted">
                      {formatOrderDate(item.created_at)}
                    </p>
                  </div>
                  {!item.read_at ? (
                    <Button
                      className="min-h-9 px-3 py-2 text-xs"
                      disabled={actionPending}
                      onClick={() =>
                        void performAction(() => markRead(item.id))
                      }
                      variant="outline"
                    >
                      {actionPending ? "Updating..." : "Mark as read"}
                    </Button>
                  ) : null}
                </div>
                {item.order_id ? (
                  <Link
                    className="justify-self-start text-sm font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    href={`/orders/${item.order_id}`}
                  >
                    View order
                  </Link>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {nextCursor ? (
        <Button
          className="justify-self-start"
          disabled={actionPending}
          onClick={() => void performAction(loadMore)}
          variant="outline"
        >
          {actionPending ? "Loading..." : "Load older notifications"}
        </Button>
      ) : null}
    </div>
  );
}
