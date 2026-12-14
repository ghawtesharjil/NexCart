"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { ProductResponse } from "@/types/product";
import type { VendorOrderResponse } from "@/types/order";

const LOW_STOCK_THRESHOLD = 5;
const ORDER_STATUSES = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

interface ProductPerformance {
  product: ProductResponse;
  unitsSold: number;
  ordersReceived: number;
  deliveredQuantity: number;
  salesRevenueCents: number;
}

function toCents(amount: string): number {
  return Math.round(Number(amount) * 100);
}

function formatRevenue(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

function getStockLabel(stock: number): string {
  if (stock === 0) {
    return "Out of stock";
  }
  if (stock <= LOW_STOCK_THRESHOLD) {
    return "Low stock";
  }
  return "In stock";
}

function getStockClass(stock: number): string {
  if (stock === 0) {
    return "bg-red-50 text-red-800";
  }
  if (stock <= LOW_STOCK_THRESHOLD) {
    return "bg-amber-50 text-amber-900";
  }
  return "bg-emerald-50 text-emerald-800";
}

function getOrderBarClass(status: (typeof ORDER_STATUSES)[number]): string {
  switch (status) {
    case "pending":
      return "bg-amber-500";
    case "processing":
      return "bg-sky-600";
    case "shipped":
      return "bg-violet-600";
    case "delivered":
      return "bg-emerald-600";
    case "cancelled":
      return "bg-red-500";
  }
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <Card className="min-w-0 p-5">
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className="mt-2 break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        {value}
      </p>
      <p className="mt-2 text-xs leading-5 text-muted">{detail}</p>
    </Card>
  );
}

export function VendorDashboardWorkspace({
  products,
  orders,
}: {
  products: ProductResponse[];
  orders: VendorOrderResponse[];
}) {
  const [selectedProductId, setSelectedProductId] = useState("all");

  const productPerformance = useMemo<ProductPerformance[]>(
    () =>
      products.map((product) => {
        const productOrders = orders.filter((order) =>
          order.items.some((item) => item.product_id === product.id),
        );
        const lineItems = productOrders.flatMap((order) =>
          order.items.filter((item) => item.product_id === product.id),
        );

        return {
          product,
          unitsSold: lineItems.reduce(
            (total, item) => total + item.units_sold,
            0,
          ),
          ordersReceived: productOrders.length,
          deliveredQuantity: lineItems.reduce(
            (total, item) => total + item.delivered_quantity,
            0,
          ),
          salesRevenueCents: lineItems.reduce(
            (total, item) => total + toCents(item.sales_revenue),
            0,
          ),
        };
      }),
    [orders, products],
  );

  const selectedProduct =
    products.find((product) => String(product.id) === selectedProductId) ?? null;
  const visibleProducts = selectedProduct ? [selectedProduct] : products;
  const visibleProductIds = new Set(visibleProducts.map((product) => product.id));
  const visiblePerformance = productPerformance.filter((performance) =>
    visibleProductIds.has(performance.product.id),
  );
  const visibleOrders = selectedProduct
    ? orders.filter((order) =>
        order.items.some((item) => item.product_id === selectedProduct.id),
      )
    : orders;

  const orderCounts = ORDER_STATUSES.map((status) => ({
    status,
    count: visibleOrders.filter((order) => order.status === status).length,
  }));
  const largestStatusCount = Math.max(
    1,
    ...orderCounts.map((entry) => entry.count),
  );
  const totalUnitsSold = visiblePerformance.reduce(
    (total, performance) => total + performance.unitsSold,
    0,
  );
  const deliveredOrders = orderCounts.find(
    (entry) => entry.status === "delivered",
  )?.count ?? 0;
  const openOrders =
    (orderCounts.find((entry) => entry.status === "pending")?.count ?? 0) +
    (orderCounts.find((entry) => entry.status === "processing")?.count ?? 0);
  const totalRevenueCents = visiblePerformance.reduce(
    (total, performance) => total + performance.salesRevenueCents,
    0,
  );
  const availableStock = visibleProducts.reduce(
    (total, product) => total + product.stock,
    0,
  );
  const productsInStock = visibleProducts.filter(
    (product) => product.stock > 0,
  ).length;
  const lowStockProducts = visiblePerformance
    .filter((performance) => performance.product.stock <= LOW_STOCK_THRESHOLD)
    .sort((left, right) => left.product.stock - right.product.stock);
  const bestSeller = [...visiblePerformance]
    .filter((performance) => performance.unitsSold > 0)
    .sort(
      (left, right) =>
        right.unitsSold - left.unitsSold ||
        left.product.name.localeCompare(right.product.name),
    )[0];
  const revenueProducts = [...visiblePerformance]
    .sort(
      (left, right) =>
        right.salesRevenueCents - left.salesRevenueCents ||
        left.product.name.localeCompare(right.product.name),
    )
    .slice(0, 5);
  const largestProductRevenue = Math.max(
    1,
    ...revenueProducts.map((performance) => performance.salesRevenueCents),
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <label
            className="mb-2 block text-sm font-medium text-foreground"
            htmlFor="vendor-product-filter"
          >
            Performance view
          </label>
          <select
            id="vendor-product-filter"
            className="min-h-11 w-full rounded-xl border border-border bg-white px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:min-w-72"
            onChange={(event) => setSelectedProductId(event.target.value)}
            value={selectedProduct ? String(selectedProduct.id) : "all"}
          >
            <option value="all">All products</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
              </option>
            ))}
          </select>
        </div>
        <p className="text-sm text-muted">
          All-time performance
          {selectedProduct ? ` · ${selectedProduct.name}` : ""}
        </p>
      </div>

      <section aria-labelledby="vendor-metrics-heading">
        <h2
          className="mb-4 text-xl font-semibold text-foreground"
          id="vendor-metrics-heading"
        >
          Store performance
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Products listed"
            value={String(visibleProducts.length)}
            detail="Your active product listings"
          />
          <MetricCard
            label="Products in stock"
            value={String(productsInStock)}
            detail="Listings with at least one unit available"
          />
          <MetricCard
            label="Units sold"
            value={String(totalUnitsSold)}
            detail="Verified paid orders, excluding cancellations and processed full refunds"
          />
          <MetricCard
            label="Orders received"
            value={String(visibleOrders.length)}
            detail="Orders containing your products, including order history"
          />
          <MetricCard
            label="Delivered orders"
            value={String(deliveredOrders)}
            detail="Orders marked delivered"
          />
          <MetricCard
            label="Pending + processing"
            value={String(openOrders)}
            detail="Orders that still need fulfillment"
          />
          <MetricCard
            label="Net sales revenue"
            value={formatRevenue(totalRevenueCents)}
            detail="Paid order value allocated to your items, less processed full refunds"
          />
          <MetricCard
            label="Available stock"
            value={String(availableStock)}
            detail="Total units currently listed across this view"
          />
        </div>
      </section>

      <section
        aria-labelledby="vendor-sales-overview-heading"
        className="space-y-4"
      >
        <div>
          <h2
            className="text-xl font-semibold text-foreground"
            id="vendor-sales-overview-heading"
          >
            Sales and order overview
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Revenue uses verified paid orders, allocates order discounts across
            line items, and excludes cancelled orders and processed full
            refunds. Low stock means {LOW_STOCK_THRESHOLD} or fewer units.
          </p>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <Card className="space-y-5 p-5 sm:p-6">
            <div>
              <h3 className="font-semibold text-foreground">
                Orders by status
              </h3>
              <p className="mt-1 text-sm text-muted">
                Order counts for the selected performance view. Status is
                view-only for vendors; platform admins manage all fulfillment
                transitions.
              </p>
            </div>
            <div aria-label="Orders by status" className="space-y-4">
              {orderCounts.map(({ status, count }) => (
                <div key={status} className="space-y-1.5">
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="capitalize text-foreground">{status}</span>
                    <span className="font-medium tabular-nums text-foreground">
                      {count}
                    </span>
                  </div>
                  <div
                    aria-label={`${status} orders`}
                    aria-valuemax={largestStatusCount}
                    aria-valuemin={0}
                    aria-valuenow={count}
                    className="h-2.5 overflow-hidden rounded-full bg-soft"
                    role="progressbar"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] ${getOrderBarClass(status)}`}
                      style={{
                        width: `${(count / largestStatusCount) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-5 p-5 sm:p-6">
            <div>
              <h3 className="font-semibold text-foreground">
                Sales by product
              </h3>
              <p className="mt-1 text-sm text-muted">
                Top products by net sales revenue
              </p>
            </div>
            {revenueProducts.length === 0 ? (
              <p className="text-sm leading-6 text-muted">
                Sales will appear here after a customer payment is verified.
              </p>
            ) : (
              <div aria-label="Sales by product" className="space-y-4">
                {revenueProducts.map((performance) => (
                  <div key={performance.product.id} className="space-y-1.5">
                    <div className="flex justify-between gap-3 text-sm">
                      <Link
                        className="min-w-0 truncate font-medium text-foreground hover:text-brand"
                        href={`/vendor/products/${performance.product.id}/edit`}
                      >
                        {performance.product.name}
                      </Link>
                      <span className="shrink-0 tabular-nums text-foreground">
                        {formatRevenue(performance.salesRevenueCents)}
                      </span>
                    </div>
                    <div
                      aria-label={`${performance.product.name} net revenue`}
                      aria-valuemax={largestProductRevenue}
                      aria-valuemin={0}
                      aria-valuenow={performance.salesRevenueCents}
                      className="h-2.5 overflow-hidden rounded-full bg-soft"
                      role="progressbar"
                    >
                      <div
                        className="h-full rounded-full bg-brand transition-[width]"
                        style={{
                          width: `${(performance.salesRevenueCents / largestProductRevenue) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </section>

      <section
        aria-labelledby="vendor-product-performance-heading"
        className="space-y-4"
      >
        <div>
          <h2
            className="text-xl font-semibold text-foreground"
            id="vendor-product-performance-heading"
          >
            Product performance and inventory
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Compare stock, sold units, incoming order volume, deliveries, and
            net sales by listing.
          </p>
        </div>

        {products.length === 0 ? (
          <EmptyState
            title="No products listed yet"
            description="Create your first listing to see inventory and sales performance here."
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                <thead className="bg-soft/70 text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-4 font-semibold">Product</th>
                    <th className="px-4 py-4 font-semibold">Stock</th>
                    <th className="px-4 py-4 font-semibold">Units sold</th>
                    <th className="px-4 py-4 font-semibold">Orders</th>
                    <th className="px-4 py-4 font-semibold">Delivered qty.</th>
                    <th className="px-4 py-4 font-semibold">Net sales</th>
                    <th className="px-5 py-4 font-semibold">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...visiblePerformance]
                    .sort(
                      (left, right) =>
                        right.unitsSold - left.unitsSold ||
                        left.product.name.localeCompare(right.product.name),
                    )
                    .map((performance) => (
                      <tr key={performance.product.id}>
                        <td className="px-5 py-4">
                          <div className="font-medium text-foreground">
                            {performance.product.name}
                          </div>
                          <div className="mt-1 text-xs text-muted">
                            {performance.product.category}
                          </div>
                          {bestSeller?.product.id === performance.product.id ? (
                            <span className="mt-2 inline-flex rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800">
                              Best seller
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getStockClass(performance.product.stock)}`}
                          >
                            {performance.product.stock} ·{" "}
                            {getStockLabel(performance.product.stock)}
                          </span>
                        </td>
                        <td className="px-4 py-4 tabular-nums text-foreground">
                          {performance.unitsSold}
                        </td>
                        <td className="px-4 py-4 tabular-nums text-foreground">
                          {performance.ordersReceived}
                        </td>
                        <td className="px-4 py-4 tabular-nums text-foreground">
                          {performance.deliveredQuantity}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-foreground">
                          {formatRevenue(performance.salesRevenueCents)}
                        </td>
                        <td className="px-5 py-4">
                          <Link
                            aria-label={`Manage ${performance.product.name}`}
                            className="font-semibold text-brand hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                            href={`/vendor/products/${performance.product.id}/edit`}
                          >
                            Manage
                          </Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <section
        aria-labelledby="vendor-inventory-insights-heading"
        className="grid gap-5 xl:grid-cols-2"
      >
        <Card className="space-y-4 p-5 sm:p-6">
          <div>
            <h2
              className="font-semibold text-foreground"
              id="vendor-inventory-insights-heading"
            >
              Low-stock products
            </h2>
            <p className="mt-1 text-sm text-muted">
              Listings with {LOW_STOCK_THRESHOLD} or fewer units available
            </p>
          </div>
          {lowStockProducts.length === 0 ? (
            <p className="text-sm text-muted">
              No products in this view are at the low-stock threshold.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {lowStockProducts.slice(0, 5).map((performance) => (
                <li
                  key={performance.product.id}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <Link
                      className="block truncate font-medium text-foreground hover:text-brand"
                      href={`/vendor/products/${performance.product.id}/edit`}
                    >
                      {performance.product.name}
                    </Link>
                    <span
                      className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getStockClass(performance.product.stock)}`}
                    >
                      {getStockLabel(performance.product.stock)}
                    </span>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums text-foreground">
                    {performance.product.stock} units
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="space-y-4 p-5 sm:p-6">
          <div>
            <h2 className="font-semibold text-foreground">Top seller</h2>
            <p className="mt-1 text-sm text-muted">
              Best-selling product in the selected view
            </p>
          </div>
          {bestSeller ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Link
                  className="font-semibold text-foreground hover:text-brand"
                  href={`/vendor/products/${bestSeller.product.id}/edit`}
                >
                  {bestSeller.product.name}
                </Link>
                <p className="mt-1 text-sm text-muted">
                  {bestSeller.unitsSold} verified units sold
                </p>
              </div>
              <p className="text-lg font-semibold text-foreground">
                {formatRevenue(bestSeller.salesRevenueCents)}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">
              Verified sales will identify your best seller here.
            </p>
          )}
        </Card>
      </section>
    </div>
  );
}
