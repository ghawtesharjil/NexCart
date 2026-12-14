import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { formatCartAmount } from "@/lib/format-cart-amount";
import type { OrderResponse } from "@/types/order";

interface OrderSummaryProps {
  order: OrderResponse;
  showShippingAddress?: boolean;
  children?: ReactNode;
}

export function formatOrderDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

export function OrderSummary({
  children,
  order,
  showShippingAddress = true,
}: OrderSummaryProps) {
  return (
    <Card className="grid gap-6 p-5 sm:p-7">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            Order #{order.id}
          </h2>
          <p className="mt-1 text-sm text-muted">
            Placed {formatOrderDate(order.created_at)}
          </p>
        </div>
        <p className="text-lg font-semibold text-foreground">
          {formatCartAmount(order.total_amount)}
        </p>
      </div>

      <dl className="grid gap-3 border-y border-border py-5 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted">
            Order status
          </dt>
          <dd className="mt-1 break-words font-medium capitalize text-foreground">
            {order.status}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted">
            Payment status
          </dt>
          <dd className="mt-1 break-words font-medium capitalize text-foreground">
            {order.payment_status}
          </dd>
        </div>
        {showShippingAddress ? (
          <div className="sm:col-span-2">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">
              Shipping address
            </dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
              {order.shipping_address}
            </dd>
          </div>
        ) : null}
      </dl>

      {order.payment_status === "pending" && order.status !== "cancelled" ? (
        <p
          role="status"
          className="rounded-xl bg-soft px-4 py-3 text-sm leading-6 text-foreground"
        >
          Payment is pending.
        </p>
      ) : null}

      <div>
        <h3 className="font-semibold text-foreground">Items</h3>
        <ul className="mt-3 divide-y divide-border">
          {order.items.map((item) => (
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
      </div>

      <dl className="grid gap-3 border-t border-border pt-5">
        {order.subtotal_amount !== null ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-sm text-muted">Merchandise subtotal</dt>
            <dd className="font-medium text-foreground">
              {formatCartAmount(order.subtotal_amount)}
            </dd>
          </div>
        ) : null}
        {order.discount_amount !== null &&
        Number(order.discount_amount) > 0 ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-sm text-muted">
              Coupon discount{order.coupon_code ? ` (${order.coupon_code})` : ""}
            </dt>
            <dd className="font-medium text-brand">
              −{formatCartAmount(order.discount_amount)}
            </dd>
          </div>
        ) : null}
        {order.delivery_fee !== null ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-sm text-muted">Delivery</dt>
            <dd className="font-medium text-foreground">
              {Number(order.delivery_fee) === 0
                ? "Free"
                : formatCartAmount(order.delivery_fee)}
            </dd>
          </div>
        ) : null}
        <p className="text-xs leading-5 text-muted">
          All prices are inclusive of applicable taxes.
        </p>
      </dl>

      {children}
    </Card>
  );
}
