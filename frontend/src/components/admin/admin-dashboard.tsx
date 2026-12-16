"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ProductImage } from "@/components/products/product-image";
import { CommerceManagement } from "@/components/admin/commerce-management";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  createAdminRefund,
  decideAdminVendor,
  getAdminApiErrorMessage,
  getAdminCleanupJob,
  getAdminCleanupJobs,
  getAdminOrders,
  getAdminVendors,
  refreshAdminRefund,
  requeueAdminCleanupJob,
  retryAdminCleanupJobs,
  updateAdminOrderStatus,
} from "@/lib/api/admin";
import {
  createProduct,
  deleteProduct,
  getMyProducts,
  getProductApiErrorMessage,
} from "@/lib/api/products";
import { formatProductPrice } from "@/lib/format-product-price";
import type {
  AdminPaymentRefundResponse,
  CleanupBatchResponse,
  CleanupJobResponse,
  CleanupJobStatus,
} from "@/types/admin";
import type {
  OrderStatus,
  OrderResponse,
  OrderStatusUpdate,
} from "@/types/order";
import type { ProductCreate, ProductResponse } from "@/types/product";
import type { AdminVendorResponse } from "@/types/vendor";

type AdminSection =
  | "overview"
  | "vendors"
  | "products"
  | "orders"
  | "cleanup"
  | "commerce";
type AdminOrderStatus = OrderStatusUpdate["status"];
const orderStatuses: OrderStatus[] = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];

type ResourceState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

const initialResource = <T,>(): ResourceState<T> => ({ status: "loading" });

const sections: { id: AdminSection; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "vendors", label: "Vendors" },
  { id: "products", label: "Products" },
  { id: "orders", label: "Orders" },
  { id: "commerce", label: "Coupons & returns" },
  { id: "cleanup", label: "Image cleanup" },
];

const cleanupStatuses: { value: CleanupJobStatus | ""; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "pending", label: "Pending" },
  { value: "processing", label: "Processing" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
];

const CLEANUP_JOBS_PAGE_SIZE = 50;

function formatDate(value: string | null | undefined): string {
  if (!value) {
    return "Not available";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not available"
    : date.toLocaleString();
}

function formatStatus(status: string): string {
  return status.replace(/_/g, " ");
}

function formatOrderStatusOption(status: string): string {
  const label = formatStatus(status);
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

function formatRefundNotice(orderId: number, status: string): string {
  if (status === "processed") {
    return `Razorpay reports the refund for order #${orderId} as processed.`;
  }
  if (status === "failed") {
    return `Razorpay reports that the refund for order #${orderId} failed.`;
  }
  if (status === "unknown") {
    return `Razorpay could not confirm the refund status for order #${orderId}. Check the status again before taking further action.`;
  }
  return `Refund request for order #${orderId} is pending with Razorpay.`;
}

function statusClass(status: string): string {
  if (
    ["approved", "active", "completed", "delivered", "paid", "processed", "refunded"].includes(
      status,
    )
  ) {
    return "bg-emerald-50 text-emerald-800";
  }
  if (["pending", "processing", "shipped"].includes(status)) {
    return "bg-amber-50 text-amber-800";
  }
  if (["rejected", "inactive", "failed", "cancelled"].includes(status)) {
    return "bg-red-50 text-red-800";
  }
  return "bg-soft text-muted";
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusClass(status)}`}
    >
      {formatOrderStatusOption(status)}
    </span>
  );
}

function formatOrderTransitions(order: OrderResponse): AdminOrderStatus[] {
  if (order.payment_status === "paid") {
    if (order.status === "pending") {
      return ["processing"];
    }
    if (order.status === "processing") {
      return ["shipped"];
    }
    if (order.status === "shipped") {
      return ["delivered"];
    }
  }
  if (
    order.payment_status !== "paid" &&
    !order.has_payment_session &&
    ["pending", "processing", "shipped"].includes(order.status)
  ) {
    return ["cancelled"];
  }
  return [];
}

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
        {value}
      </p>
      <p className="mt-2 text-xs leading-5 text-muted">{detail}</p>
    </Card>
  );
}

export function AdminDashboard() {
  const { sessionActive, status: authStatus } = useAuth();
  const [activeSection, setActiveSection] = useState<AdminSection>("overview");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [vendors, setVendors] =
    useState<ResourceState<AdminVendorResponse[]>>(initialResource);
  const [products, setProducts] =
    useState<ResourceState<ProductResponse[]>>(initialResource);
  const [orders, setOrders] =
    useState<ResourceState<OrderResponse[]>>(initialResource);
  const [cleanupJobs, setCleanupJobs] =
    useState<ResourceState<CleanupJobResponse[]>>(initialResource);
  const [cleanupFilter, setCleanupFilter] =
    useState<CleanupJobStatus | "">("");
  const [cleanupReloadVersion, setCleanupReloadVersion] = useState(0);
  const [cleanupOffset, setCleanupOffset] = useState(0);
  const [hasMoreCleanupJobs, setHasMoreCleanupJobs] = useState(false);
  const [loadingMoreJobs, setLoadingMoreJobs] = useState(false);
  const [cleanupPaginationError, setCleanupPaginationError] = useState<
    string | null
  >(null);
  const cleanupQueryVersionRef = useRef(0);
  const cleanupPageRequestRef = useRef<AbortController | null>(null);
  const [selectedCleanupJob, setSelectedCleanupJob] =
    useState<CleanupJobResponse | null>(null);
  const [loadingCleanupDetailId, setLoadingCleanupDetailId] = useState<
    number | null
  >(null);
  const [vendorActionId, setVendorActionId] = useState<number | null>(null);
  const [productActionId, setProductActionId] = useState<number | null>(null);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [orderActionId, setOrderActionId] = useState<number | null>(null);
  const [refundActionId, setRefundActionId] = useState<number | null>(null);
  const [refundsByOrder, setRefundsByOrder] = useState<
    Record<number, AdminPaymentRefundResponse>
  >({});
  const [cleanupAction, setCleanupAction] = useState<
    number | null
  >(null);
  const [processingCleanupBatch, setProcessingCleanupBatch] = useState(false);
  const [selectedOrderStatuses, setSelectedOrderStatuses] = useState<
    Record<number, AdminOrderStatus | "">
  >({});
  const [vendorNotice, setVendorNotice] = useState<string | null>(null);
  const [vendorError, setVendorError] = useState<string | null>(null);
  const [productNotice, setProductNotice] = useState<string | null>(null);
  const [productError, setProductError] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);

  const invalidateCleanupPagination = useCallback(() => {
    cleanupQueryVersionRef.current += 1;
    cleanupPageRequestRef.current?.abort();
    cleanupPageRequestRef.current = null;
    setCleanupOffset(0);
    setHasMoreCleanupJobs(false);
    setLoadingMoreJobs(false);
    setCleanupPaginationError(null);
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated" || !sessionActive) {
      return;
    }

    const controller = new AbortController();
    void Promise.allSettled([
      getAdminVendors(sessionActive, controller.signal),
      getMyProducts(sessionActive, controller.signal),
      getAdminOrders(sessionActive, controller.signal),
    ]).then(([vendorResult, productResult, orderResult]) => {
      if (controller.signal.aborted) {
        return;
      }

      setVendors(
        vendorResult.status === "fulfilled"
          ? { status: "ready", data: vendorResult.value }
          : {
              status: "error",
              message: getAdminApiErrorMessage(vendorResult.reason),
            },
      );
      setProducts(
        productResult.status === "fulfilled"
          ? { status: "ready", data: productResult.value }
          : {
              status: "error",
              message: getAdminApiErrorMessage(productResult.reason),
            },
      );
      setOrders(
        orderResult.status === "fulfilled"
          ? { status: "ready", data: orderResult.value }
          : {
              status: "error",
              message: getAdminApiErrorMessage(orderResult.reason),
            },
      );
    });

    return () => controller.abort();
  }, [sessionActive, authStatus, reloadVersion]);

  useEffect(() => {
    if (authStatus !== "authenticated" || !sessionActive) {
      return;
    }

    const requestVersion = cleanupQueryVersionRef.current + 1;
    cleanupQueryVersionRef.current = requestVersion;
    const controller = new AbortController();

    void getAdminCleanupJobs(sessionActive, {
      limit: CLEANUP_JOBS_PAGE_SIZE,
      offset: 0,
      status: cleanupFilter || undefined,
      signal: controller.signal,
    })
      .then((data) => {
        if (
          !controller.signal.aborted &&
          cleanupQueryVersionRef.current === requestVersion
        ) {
          setCleanupJobs({ status: "ready", data });
          setCleanupOffset(data.length);
          setHasMoreCleanupJobs(data.length === CLEANUP_JOBS_PAGE_SIZE);
        }
      })
      .catch((error: unknown) => {
        if (
          !controller.signal.aborted &&
          cleanupQueryVersionRef.current === requestVersion
        ) {
          setCleanupJobs({
            status: "error",
            message: getAdminApiErrorMessage(error),
          });
        }
      });

    return () => {
      controller.abort();
      if (cleanupQueryVersionRef.current === requestVersion) {
        cleanupQueryVersionRef.current += 1;
      }
      cleanupPageRequestRef.current?.abort();
      cleanupPageRequestRef.current = null;
    };
  }, [sessionActive, authStatus, cleanupFilter, cleanupReloadVersion]);

  const pendingVendorCount = useMemo(
    () =>
      vendors.status === "ready"
        ? vendors.data.filter((vendor) => vendor.vendor_status === "pending")
            .length
        : null,
    [vendors],
  );

  const refreshDashboard = useCallback(() => {
    setVendors({ status: "loading" });
    setProducts({ status: "loading" });
    setOrders({ status: "loading" });
    setCleanupJobs({ status: "loading" });
    invalidateCleanupPagination();
    setSelectedCleanupJob(null);
    setReloadVersion((version) => version + 1);
    setCleanupReloadVersion((version) => version + 1);
    setVendorNotice(null);
    setVendorError(null);
    setProductNotice(null);
    setProductError(null);
    setOrderNotice(null);
    setOrderError(null);
    setRefundsByOrder({});
    setCleanupNotice(null);
    setCleanupError(null);
  }, [invalidateCleanupPagination]);

  function handleCleanupFilterChange(value: CleanupJobStatus | "") {
    invalidateCleanupPagination();
    setCleanupJobs({ status: "loading" });
    setSelectedCleanupJob(null);
    setCleanupFilter(value);
  }

  async function handleVendorDecision(
    vendor: AdminVendorResponse,
    decision: "approve" | "reject",
  ) {
    if (!sessionActive) {
      setVendorError("Your administrator session is no longer available.");
      return;
    }
    if (
      decision === "approve" &&
      vendor.vendor_status === "rejected" &&
      !window.confirm(
        `Review ${vendor.vendor_profile?.business_name ?? vendor.full_name}'s application details before reapproving this vendor?`,
      )
    ) {
      return;
    }

    setVendorActionId(vendor.id);
    setVendorNotice(null);
    setVendorError(null);
    try {
      const updatedVendor = await decideAdminVendor(
        sessionActive,
        vendor.id,
        decision,
      );
      setVendors((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: current.data.map((item) =>
                item.id === updatedVendor.id ? updatedVendor : item,
              ),
            }
          : current,
      );
      setVendorNotice(
        `${updatedVendor.full_name} was ${decision === "approve" ? "approved" : "rejected"}.`,
      );
    } catch (error) {
      setVendorError(getAdminApiErrorMessage(error));
    } finally {
      setVendorActionId(null);
    }
  }

  async function handleCreateProduct(
    productInput: ProductCreate,
  ): Promise<ProductResponse> {
    if (!sessionActive) {
      const message = "Your administrator session is no longer available.";
      setProductError(message);
      throw new Error(message);
    }

    setCreatingProduct(true);
    setProductNotice(null);
    setProductError(null);
    try {
      const created = await createProduct(sessionActive, productInput);
      setProducts((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: [
                created,
                ...current.data.filter((item) => item.id !== created.id),
              ],
            }
          : { status: "ready", data: [created] },
      );
      setProductNotice(`Added product "${created.name}" (#${created.id}).`);
      return created;
    } catch (error) {
      const message = getProductApiErrorMessage(error);
      setProductError(message);
      throw new Error(message);
    } finally {
      setCreatingProduct(false);
    }
  }

  async function handleDeleteProduct(product: ProductResponse) {
    if (!sessionActive) {
      setProductError("Your administrator session is no longer available.");
      return;
    }
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Delete "${product.name}" (#${product.id})? This permanently removes the product listing.`,
      )
    ) {
      return;
    }

    setProductActionId(product.id);
    setProductNotice(null);
    setProductError(null);
    try {
      const result = await deleteProduct(sessionActive, product.id);
      setProducts((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: current.data.filter((item) => item.id !== product.id),
            }
          : current,
      );
      const baseNotice =
        result.message || `Deleted "${product.name}" (#${product.id}).`;
      setProductNotice(
        result.cleanup_warning
          ? `${baseNotice} ${result.cleanup_warning}`
          : baseNotice,
      );
      if (product.image_url) {
        invalidateCleanupPagination();
        setSelectedCleanupJob(null);
        setCleanupJobs({ status: "loading" });
        setCleanupReloadVersion((version) => version + 1);
      }
    } catch (error) {
      setProductError(getProductApiErrorMessage(error));
    } finally {
      setProductActionId(null);
    }
  }

  async function handleAdminRefund(order: OrderResponse) {
    if (!sessionActive) {
      setOrderError("Your administrator session is no longer available.");
      return;
    }
    if (
      order.payment_status !== "paid" ||
      !order.razorpay_payment_id ||
      order.refund
    ) {
      setOrderError(
        "A refund can only be initiated for a paid order with no existing refund operation.",
      );
      return;
    }
    if (
      !window.confirm(
        `Initiate a full Razorpay refund of ${formatProductPrice(Number(order.total_amount))} for order #${order.id}?`,
      )
    ) {
      return;
    }

    setRefundActionId(order.id);
    setOrderNotice(null);
    setOrderError(null);
    try {
      const refund = await createAdminRefund(sessionActive, order.id);
      setRefundsByOrder((current) => ({
        ...current,
        [refund.order_id]: refund,
      }));
      setOrderNotice(formatRefundNotice(order.id, refund.status));
      try {
        setOrders({
          status: "ready",
          data: await getAdminOrders(sessionActive),
        });
      } catch (error) {
        setOrderError(
          `The refund operation was recorded with status ${formatStatus(refund.status)}, but the order list could not be refreshed. ${getAdminApiErrorMessage(error)}`,
        );
      }
    } catch (error) {
      setOrderError(getAdminApiErrorMessage(error));
    } finally {
      setRefundActionId(null);
    }
  }

  async function handleRefreshAdminRefund(orderId: number, refundId: number) {
    if (!sessionActive) {
      setOrderError("Your administrator session is no longer available.");
      return;
    }

    setRefundActionId(orderId);
    setOrderNotice(null);
    setOrderError(null);
    try {
      const refund = await refreshAdminRefund(sessionActive, refundId);
      setRefundsByOrder((current) => ({
        ...current,
        [refund.order_id]: refund,
      }));
      setOrderNotice(formatRefundNotice(orderId, refund.status));
      try {
        setOrders({
          status: "ready",
          data: await getAdminOrders(sessionActive),
        });
      } catch (error) {
        setOrderError(
          `Refund status is ${formatStatus(refund.status)}, but the order list could not be refreshed. ${getAdminApiErrorMessage(error)}`,
        );
      }
    } catch (error) {
      setOrderError(getAdminApiErrorMessage(error));
    } finally {
      setRefundActionId(null);
    }
  }

  async function handleOrderStatusUpdate(orderId: number) {
    if (!sessionActive) {
      setOrderError("Your administrator session is no longer available.");
      return;
    }

    const nextStatus = selectedOrderStatuses[orderId];
    if (!nextStatus) {
      setOrderError("Choose an available next status before saving.");
      return;
    }
    if (
      nextStatus === "cancelled" &&
      !window.confirm(
        `Cancel order #${orderId}? This cannot be undone and will restore eligible stock.`,
      )
    ) {
      return;
    }

    setOrderActionId(orderId);
    setOrderNotice(null);
    setOrderError(null);
    try {
      const updatedOrder = await updateAdminOrderStatus(sessionActive, orderId, {
        status: nextStatus,
      });
      setOrders((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: current.data.map((item) =>
                item.id === updatedOrder.id ? updatedOrder : item,
              ),
            }
          : current,
      );
      setSelectedOrderStatuses((current) => ({
        ...current,
        [orderId]: "",
      }));
      setOrderNotice(`Order #${orderId} was updated to ${nextStatus}.`);
    } catch (error) {
      setOrderError(getAdminApiErrorMessage(error));
    } finally {
      setOrderActionId(null);
    }
  }

  async function handleLoadMoreCleanupJobs() {
    if (
      !sessionActive ||
      cleanupJobs.status !== "ready" ||
      !hasMoreCleanupJobs ||
      cleanupPageRequestRef.current
    ) {
      return;
    }

    const requestVersion = cleanupQueryVersionRef.current;
    const requestOffset = cleanupOffset;
    const controller = new AbortController();
    cleanupPageRequestRef.current = controller;
    setLoadingMoreJobs(true);
    setCleanupPaginationError(null);
    try {
      const nextPage = await getAdminCleanupJobs(sessionActive, {
        limit: CLEANUP_JOBS_PAGE_SIZE,
        offset: requestOffset,
        status: cleanupFilter || undefined,
        signal: controller.signal,
      });
      if (
        controller.signal.aborted ||
        cleanupQueryVersionRef.current !== requestVersion
      ) {
        return;
      }

      setCleanupJobs((current) => {
        if (current.status !== "ready") {
          return current;
        }

        const existingIds = new Set(current.data.map((job) => job.id));
        const uniquePage = nextPage.filter((job) => {
          if (existingIds.has(job.id)) {
            return false;
          }
          existingIds.add(job.id);
          return true;
        });

        return {
          status: "ready",
          data: [...current.data, ...uniquePage],
        };
      });
      setCleanupOffset(requestOffset + nextPage.length);
      setHasMoreCleanupJobs(nextPage.length === CLEANUP_JOBS_PAGE_SIZE);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        cleanupQueryVersionRef.current === requestVersion
      ) {
        setCleanupPaginationError(getAdminApiErrorMessage(error));
      }
    } finally {
      if (cleanupPageRequestRef.current === controller) {
        cleanupPageRequestRef.current = null;
        if (cleanupQueryVersionRef.current === requestVersion) {
          setLoadingMoreJobs(false);
        }
      }
    }
  }

  async function handleCleanupDetail(jobId: number) {
    if (!sessionActive) {
      setCleanupError("Your administrator session is no longer available.");
      return;
    }
    if (selectedCleanupJob?.id === jobId) {
      setSelectedCleanupJob(null);
      return;
    }

    setLoadingCleanupDetailId(jobId);
    setCleanupError(null);
    try {
      setSelectedCleanupJob(await getAdminCleanupJob(sessionActive, jobId));
    } catch (error) {
      setCleanupError(getAdminApiErrorMessage(error));
    } finally {
      setLoadingCleanupDetailId(null);
    }
  }

  async function handleProcessDueCleanupJobs() {
    if (!sessionActive) {
      setCleanupError("Your administrator session is no longer available.");
      return;
    }
    if (
      !window.confirm(
        "Process up to 25 due product image cleanup jobs? The server checks that each image is no longer referenced before deleting it.",
      )
    ) {
      return;
    }

    setProcessingCleanupBatch(true);
    setCleanupNotice(null);
    setCleanupError(null);
    try {
      const result: CleanupBatchResponse =
        await retryAdminCleanupJobs(sessionActive);
      setCleanupNotice(
        `Cleanup batch finished: ${result.claimed} claimed, ${result.deleted} deleted, ${result.retrying} scheduled to retry, ${result.failed} failed, and ${result.deferred_referenced} deferred because the image is still referenced.`,
      );
      invalidateCleanupPagination();
      setSelectedCleanupJob(null);
      setCleanupJobs({ status: "loading" });
      setCleanupReloadVersion((version) => version + 1);
    } catch (error) {
      setCleanupError(getAdminApiErrorMessage(error));
    } finally {
      setProcessingCleanupBatch(false);
    }
  }

  async function handleRequeueCleanupJob(job: CleanupJobResponse) {
    if (!sessionActive) {
      setCleanupError("Your administrator session is no longer available.");
      return;
    }
    if (
      job.status !== "failed" ||
      job.attempt_count < 8 ||
      job.manual_requeue_count >= 3
    ) {
      setCleanupError(
        "Only exhausted failed jobs within the manual requeue limit can be requeued.",
      );
      return;
    }
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Requeue exhausted cleanup job #${job.id}? This records the action in the audit history.`,
      )
    ) {
      return;
    }

    setCleanupAction(job.id);
    setCleanupNotice(null);
    setCleanupError(null);
    try {
      const updatedJob = await requeueAdminCleanupJob(sessionActive, job.id);
      invalidateCleanupPagination();
      setSelectedCleanupJob(updatedJob);
      setCleanupJobs({ status: "loading" });
      setCleanupNotice(`Cleanup job #${job.id} was requeued.`);
      setCleanupReloadVersion((version) => version + 1);
    } catch (error) {
      setCleanupError(getAdminApiErrorMessage(error));
    } finally {
      setCleanupAction(null);
    }
  }

  const mainLoadErrors = [vendors, products, orders].filter(
    (resource) => resource.status === "error",
  ).length;

  return (
    <div className="w-full space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
            Platform administration
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Admin dashboard
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
            Review vendors, products and orders, manage coupons and returns,
            and monitor persistent product image cleanup.
          </p>
        </div>
        <Button
          onClick={refreshDashboard}
          variant="outline"
          aria-label="Refresh admin dashboard data"
        >
          Refresh data
        </Button>
      </header>

      <nav
        aria-label="Admin sections"
        className="-mx-1 flex gap-2 overflow-x-auto border-b border-border px-1 pb-3"
        role="tablist"
      >
        {sections.map((section) => (
          <button
            key={section.id}
            id={`admin-tab-${section.id}`}
            aria-controls={`admin-panel-${section.id}`}
            aria-selected={activeSection === section.id}
            className={`min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              activeSection === section.id
                ? "bg-brand text-white"
                : "text-muted hover:bg-soft hover:text-foreground"
            }`}
            onClick={() => setActiveSection(section.id)}
            role="tab"
            type="button"
          >
            {section.label}
          </button>
        ))}
      </nav>

      <section
        id={`admin-panel-${activeSection}`}
        aria-labelledby={`admin-tab-${activeSection}`}
        role="tabpanel"
        className="space-y-6"
      >
        {activeSection === "overview" && (
          <OverviewSection
            vendors={vendors}
            products={products}
            orders={orders}
            pendingVendorCount={pendingVendorCount}
            errorCount={mainLoadErrors}
            onSelect={setActiveSection}
          />
        )}
        {activeSection === "vendors" && (
          <VendorsSection
            vendors={vendors}
            actionId={vendorActionId}
            notice={vendorNotice}
            error={vendorError}
            onDecision={handleVendorDecision}
          />
        )}
        {activeSection === "products" && (
          <ProductsSection
            products={products}
            actionId={productActionId}
            creating={creatingProduct}
            notice={productNotice}
            error={productError}
            onCreate={handleCreateProduct}
            onDelete={handleDeleteProduct}
          />
        )}
        {activeSection === "orders" && (
          <OrdersSection
            orders={orders}
            actionId={orderActionId}
            refundActionId={refundActionId}
            refunds={refundsByOrder}
            selectedStatuses={selectedOrderStatuses}
            notice={orderNotice}
            error={orderError}
            onStatusSelect={(id, value) =>
              setSelectedOrderStatuses((current) => ({
                ...current,
                [id]: value,
              }))
            }
            onUpdate={handleOrderStatusUpdate}
            onRefund={handleAdminRefund}
            onRefreshRefund={handleRefreshAdminRefund}
          />
        )}
        {activeSection === "commerce" && <CommerceManagement />}
        {activeSection === "cleanup" && (
          <CleanupSection
            jobs={cleanupJobs}
            hasMore={hasMoreCleanupJobs}
            filter={cleanupFilter}
            selectedJob={selectedCleanupJob}
            loadingDetailId={loadingCleanupDetailId}
            loadingMore={loadingMoreJobs}
            processingBatch={processingCleanupBatch}
            paginationError={cleanupPaginationError}
            action={cleanupAction}
            notice={cleanupNotice}
            error={cleanupError}
            onFilterChange={handleCleanupFilterChange}
            onLoadMore={handleLoadMoreCleanupJobs}
            onProcessDueJobs={handleProcessDueCleanupJobs}
            onSelectJob={handleCleanupDetail}
            onRequeue={handleRequeueCleanupJob}
          />
        )}
      </section>
    </div>
  );
}

function OverviewSection({
  vendors,
  products,
  orders,
  pendingVendorCount,
  errorCount,
  onSelect,
}: {
  vendors: ResourceState<AdminVendorResponse[]>;
  products: ResourceState<ProductResponse[]>;
  orders: ResourceState<OrderResponse[]>;
  pendingVendorCount: number | null;
  errorCount: number;
  onSelect: (section: AdminSection) => void;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground">
          Platform overview
        </h2>
        <p className="mt-1 text-sm text-muted">
          Counts are derived from the available admin-authorized list APIs.
        </p>
      </div>
      {errorCount > 0 && (
        <ErrorState
          title="Some dashboard data is unavailable"
          message="One or more management lists could not be loaded. Open the relevant section or refresh the dashboard to retry."
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Vendors"
          value={vendors.status === "ready" ? String(vendors.data.length) : "-"}
          detail={
            vendors.status === "ready"
              ? `${pendingVendorCount ?? 0} pending approval`
              : vendors.status === "loading"
                ? "Loading available data"
                : "Unavailable"
          }
        />
        <StatCard
          label="Products"
          value={
            products.status === "ready" ? String(products.data.length) : "-"
          }
          detail="All products returned by the admin product API"
        />
        <StatCard
          label="Orders"
          value={orders.status === "ready" ? String(orders.data.length) : "-"}
          detail="Orders returned by the admin order API"
        />
        <StatCard
          label="Vendor approvals"
          value={pendingVendorCount === null ? "-" : String(pendingVendorCount)}
          detail="Vendors awaiting an administrator decision"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {[
          {
            id: "vendors" as const,
            title: "Vendor management",
            description:
              "Review pending accounts and inspect vendor approval status.",
          },
          {
            id: "products" as const,
            title: "Product catalog",
            description:
              "Add platform products, inspect catalog details, and delete listings.",
          },
          {
            id: "orders" as const,
            title: "Order management",
            description:
              "Review order contents and use eligible status transitions.",
          },
          {
            id: "cleanup" as const,
            title: "Product image cleanup",
            description:
              "Inspect cleanup jobs, review audit history and requeue exhausted jobs.",
          },
        ].map((item) => (
          <Card key={item.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-semibold text-foreground">{item.title}</h3>
              <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
                {item.description}
              </p>
            </div>
            <Button
              className="shrink-0"
              onClick={() => onSelect(item.id)}
              variant="outline"
            >
              Open section
            </Button>
          </Card>
        ))}
      </div>
    </div>
  );
}

function VendorsSection({
  vendors,
  actionId,
  notice,
  error,
  onDecision,
}: {
  vendors: ResourceState<AdminVendorResponse[]>;
  actionId: number | null;
  notice: string | null;
  error: string | null;
  onDecision: (
    vendor: AdminVendorResponse,
    decision: "approve" | "reject",
  ) => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-foreground">
          Vendor management
        </h2>
        <p className="mt-1 text-sm text-muted">
          Review each vendor profile before deciding. Rejected vendors may be
          reapproved; the backend remains authoritative for every decision.
        </p>
      </div>
      {notice && (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
          {notice}
        </p>
      )}
      {error && <ErrorState title="Vendor action failed" message={error} />}
      {vendors.status === "loading" && (
        <LoadingIndicator label="Loading vendors..." />
      )}
      {vendors.status === "error" && (
        <ErrorState title="Could not load vendors" message={vendors.message} />
      )}
      {vendors.status === "ready" && vendors.data.length === 0 && (
        <EmptyState
          title="No vendors found"
          description="Vendor accounts returned by the platform will appear here."
        />
      )}
      {vendors.status === "ready" && vendors.data.length > 0 && (
        <div className="space-y-3">
          {vendors.data.map((vendor) => {
            const profile = vendor.vendor_profile;
            const businessDescription = profile?.business_description;
            const vendorStatus = vendor.vendor_status ?? "unknown";
            const isPending = vendor.vendor_status === "pending";
            const isRejected = vendor.vendor_status === "rejected";
            return (
              <Card
                key={vendor.id}
                className="flex flex-col gap-5 p-5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-foreground">
                      {profile?.business_name || vendor.full_name}
                    </h3>
                    <StatusBadge status={vendorStatus} />
                    {!vendor.is_active && <StatusBadge status="inactive" />}
                  </div>
                  <p className="break-all text-sm text-muted">
                    {vendor.full_name} | {vendor.email}
                  </p>
                  {typeof businessDescription === "string" &&
                    businessDescription.length > 0 && (
                    <p className="max-w-3xl text-sm leading-6 text-muted">
                      {businessDescription}
                    </p>
                  )}
                  {profile && (
                    <div className="space-y-1 text-xs text-muted">
                      <p>
                        Contact: {profile.contact_phone} | Address:{" "}
                        {profile.business_address}
                      </p>
                      <p>
                        Vendor #{vendor.id} | Joined {formatDate(vendor.created_at)}
                      </p>
                    </div>
                  )}
                </div>
                {(isPending || isRejected) && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      disabled={actionId !== null}
                      onClick={() => onDecision(vendor, "approve")}
                    >
                      {actionId === vendor.id
                        ? "Saving..."
                        : isRejected
                          ? "Reapprove vendor"
                          : "Approve vendor"}
                    </Button>
                    {isPending ? (
                      <Button
                        disabled={actionId !== null}
                        onClick={() => onDecision(vendor, "reject")}
                        variant="outline"
                      >
                        {actionId === vendor.id ? "Saving..." : "Reject vendor"}
                      </Button>
                    ) : null}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProductsSection({
  products,
  actionId,
  creating,
  notice,
  error,
  onCreate,
  onDelete,
}: {
  products: ResourceState<ProductResponse[]>;
  actionId: number | null;
  creating: boolean;
  notice: string | null;
  error: string | null;
  onCreate: (product: ProductCreate) => Promise<ProductResponse>;
  onDelete: (product: ProductResponse) => void;
}) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("0");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  async function handleAddSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedCategory = category.trim();
    const parsedPrice = Number(price);
    const parsedStock = Number(stock);

    if (
      !trimmedName ||
      trimmedName.length > 150 ||
      !trimmedCategory ||
      trimmedCategory.length > 100
    ) {
      setFormError(
        "Enter a product name of at most 150 characters and a category of at most 100 characters.",
      );
      return;
    }

    if (
      !Number.isFinite(parsedPrice) ||
      parsedPrice <= 0 ||
      parsedPrice > 99999999.99 ||
      !Number.isSafeInteger(Math.round(parsedPrice * 100)) ||
      Math.abs(parsedPrice * 100 - Math.round(parsedPrice * 100)) > 1e-6
    ) {
      setFormError(
        "Enter a price from ₹0.01 to ₹99,999,999.99 with at most two decimal places.",
      );
      return;
    }

    if (
      stock.trim() === "" ||
      !Number.isSafeInteger(parsedStock) ||
      parsedStock < 0
    ) {
      setFormError("Enter a whole-number stock amount of zero or more.");
      return;
    }

    try {
      await onCreate({
        name: trimmedName,
        category: trimmedCategory,
        price: parsedPrice,
        stock: parsedStock,
        description: description.trim() || null,
      });
      setName("");
      setCategory("");
      setPrice("");
      setStock("0");
      setDescription("");
      setShowAddForm(false);
    } catch {
      // Error banner is handled by the parent section state.
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            Platform products
          </h2>
          <p className="mt-1 text-sm text-muted">
            Add platform products, inspect catalog listings, and delete unwanted
            products. Admin-created products have no vendor assigned.
          </p>
        </div>
        <Button
          className="shrink-0"
          disabled={creating || actionId !== null}
          onClick={() => {
            setFormError(null);
            setShowAddForm((open) => !open);
          }}
          variant={showAddForm ? "outline" : "primary"}
        >
          {showAddForm ? "Cancel" : "Add product"}
        </Button>
      </div>
      {showAddForm && (
        <Card className="p-5 sm:p-6">
          <h3 className="text-lg font-semibold text-foreground">
            Add new product
          </h3>
          <p className="mt-1 text-sm text-muted">
            Creates an unassigned platform product via the admin product API.
          </p>
          <form
            className="mt-5 grid gap-4"
            noValidate
            onSubmit={handleAddSubmit}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                autoComplete="off"
                disabled={creating}
                label="Product name"
                maxLength={150}
                onChange={(event) => setName(event.target.value)}
                required
                value={name}
              />
              <Input
                disabled={creating}
                label="Category"
                maxLength={100}
                onChange={(event) => setCategory(event.target.value)}
                required
                value={category}
              />
              <Input
                disabled={creating}
                label="Price"
                max="99999999.99"
                min="0.01"
                onChange={(event) => setPrice(event.target.value)}
                required
                step="0.01"
                type="number"
                value={price}
              />
              <Input
                disabled={creating}
                label="Stock"
                min="0"
                onChange={(event) => setStock(event.target.value)}
                required
                step="1"
                type="number"
                value={stock}
              />
            </div>
            <div className="grid gap-2">
              <label
                className="text-sm font-medium text-foreground"
                htmlFor="admin-product-description"
              >
                Description (optional)
              </label>
              <textarea
                className="min-h-24 w-full rounded-xl border border-border bg-surface-raised px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:bg-soft"
                disabled={creating}
                id="admin-product-description"
                onChange={(event) => setDescription(event.target.value)}
                value={description}
              />
            </div>
            {formError && (
              <p className="text-sm text-red-700" role="alert">
                {formError}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button disabled={creating} type="submit">
                {creating ? "Creating..." : "Create product"}
              </Button>
            </div>
          </form>
        </Card>
      )}
      {notice && (
        <p
          className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          role="status"
        >
          {notice}
        </p>
      )}
      {error && <ErrorState title="Product action failed" message={error} />}
      {products.status === "loading" && (
        <LoadingIndicator label="Loading products..." />
      )}
      {products.status === "error" && (
        <ErrorState
          title="Could not load products"
          message={products.message}
        />
      )}
      {products.status === "ready" && products.data.length === 0 && (
        <EmptyState
          title="No products found"
          description="The admin product endpoint returned no products."
        />
      )}
      {products.status === "ready" && products.data.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {products.data.map((product) => (
            <Card key={product.id} className="flex flex-col overflow-hidden">
              <ProductImage
                alt={product.name}
                className="aspect-[4/3]"
                imageUrl={product.image_url}
                sizes="(min-width: 1280px) 30vw, (min-width: 640px) 45vw, 100vw"
              />
              <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold text-foreground">
                      {product.name}
                    </h3>
                    <span className="shrink-0 text-sm font-semibold text-brand">
                      {formatProductPrice(Number(product.price))}
                    </span>
                  </div>
                  <p className="text-sm text-muted">{product.category}</p>
                  {product.description && (
                    <p className="line-clamp-3 text-sm leading-6 text-muted">
                      {product.description}
                    </p>
                  )}
                  <p className="text-xs text-muted">
                    Product #{product.id} | Vendor{" "}
                    {product.vendor_id === null ? "unassigned" : `#${product.vendor_id}`}{" "}
                    | Stock {product.stock}
                  </p>
                </div>
                <Button
                  aria-label={`Delete ${product.name}`}
                  className="w-full border-red-200 text-red-700 hover:bg-red-50"
                  disabled={actionId !== null || creating}
                  onClick={() => onDelete(product)}
                  variant="outline"
                >
                  {actionId === product.id ? "Deleting..." : "Delete product"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function OrdersSection({
  orders,
  actionId,
  refundActionId,
  refunds,
  selectedStatuses,
  notice,
  error,
  onStatusSelect,
  onUpdate,
  onRefund,
  onRefreshRefund,
}: {
  orders: ResourceState<OrderResponse[]>;
  actionId: number | null;
  refundActionId: number | null;
  refunds: Record<number, AdminPaymentRefundResponse>;
  selectedStatuses: Record<number, AdminOrderStatus | "">;
  notice: string | null;
  error: string | null;
  onStatusSelect: (orderId: number, status: AdminOrderStatus | "") => void;
  onUpdate: (orderId: number) => void;
  onRefund: (order: OrderResponse) => void;
  onRefreshRefund: (orderId: number, refundId: number) => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-foreground">
          Order management
        </h2>
        <p className="mt-1 text-sm text-muted">
          All lifecycle statuses are listed; only transitions allowed by the
          order and payment state can be selected.
        </p>
      </div>
      {notice && (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
          {notice}
        </p>
      )}
      {error && <ErrorState title="Order action failed" message={error} />}
      {orders.status === "loading" && (
        <LoadingIndicator label="Loading orders..." />
      )}
      {orders.status === "error" && (
        <ErrorState title="Could not load orders" message={orders.message} />
      )}
      {orders.status === "ready" && orders.data.length === 0 && (
        <EmptyState
          title="No orders found"
          description="Orders returned by the platform admin endpoint will appear here."
        />
      )}
      {orders.status === "ready" && orders.data.length > 0 && (
        <div className="space-y-4">
          {orders.data.map((order) => {
            const transitions = formatOrderTransitions(order);
            const selectedStatus = selectedStatuses[order.id] ?? "";
            const refund = refunds[order.id] ?? order.refund;
            const canStartRefund =
              order.payment_status === "paid" &&
              Boolean(order.razorpay_payment_id) &&
              !refund;
            return (
              <Card key={order.id} className="space-y-5 p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="font-semibold text-foreground">
                      Order #{order.id}
                    </h3>
                    <p className="mt-1 text-sm text-muted">
                      Placed {formatDate(order.created_at)} | Customer #
                      {order.user_id}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge status={order.status} />
                    <StatusBadge status={order.payment_status} />
                  </div>
                </div>
                <div className="grid gap-5 lg:grid-cols-[1fr_auto]">
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-foreground">
                      Items
                    </h4>
                    {order.items.length === 0 ? (
                      <p className="text-sm text-muted">
                        No order items were returned.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {order.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm"
                          >
                            <span className="text-foreground">
                              {item.product_name} x {item.quantity}
                            </span>
                            <span className="text-muted">
                              {formatProductPrice(Number(item.line_total))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="break-words pt-2 text-xs leading-5 text-muted">
                      Shipping address: {order.shipping_address}
                    </p>
                  </div>
                  <div className="flex flex-col gap-3 border-t border-border pt-4 lg:min-w-64 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm text-muted">Order total</span>
                      <span className="font-semibold text-foreground">
                        {formatProductPrice(Number(order.total_amount))}
                      </span>
                    </div>
                    {refund ? (
                      <div className="grid gap-2 rounded-xl border border-border bg-soft p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-foreground">
                            Razorpay refund
                          </span>
                          <StatusBadge status={refund.status} />
                        </div>
                        {refund.status === "pending" ||
                        refund.status === "unknown" ? (
                          <Button
                            disabled={
                              actionId !== null || refundActionId !== null
                            }
                            onClick={() =>
                              onRefreshRefund(order.id, refund.id)
                            }
                            variant="outline"
                          >
                            {refundActionId === order.id
                              ? "Checking..."
                              : "Check refund status"}
                          </Button>
                        ) : (
                          <p className="text-xs leading-5 text-muted">
                            A refund operation already exists; a second refund
                            cannot be initiated.
                          </p>
                        )}
                      </div>
                    ) : canStartRefund ? (
                      <Button
                        disabled={
                          actionId !== null || refundActionId !== null
                        }
                        onClick={() => onRefund(order)}
                        variant="outline"
                      >
                        {refundActionId === order.id
                          ? "Submitting refund..."
                          : "Initiate full refund"}
                      </Button>
                    ) : order.payment_status === "paid" &&
                      !order.razorpay_payment_id ? (
                      <p className="text-xs leading-5 text-muted">
                        Refund unavailable: the verified Razorpay payment
                        reference is missing.
                      </p>
                    ) : null}
                    <label
                      className="text-sm font-medium text-foreground"
                      htmlFor={`order-status-${order.id}`}
                    >
                      Update status
                    </label>
                    <select
                      id={`order-status-${order.id}`}
                      className="min-h-11 rounded-xl border border-border bg-white px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
                      disabled={actionId !== null}
                      onChange={(event) =>
                        onStatusSelect(
                          order.id,
                          event.target.value as AdminOrderStatus | "",
                        )
                      }
                      value={selectedStatus}
                    >
                      <option value="">No change</option>
                      {orderStatuses.map((status) => {
                        const isCurrent = status === order.status;
                        const isAvailable =
                          status !== "pending" && transitions.includes(status);
                        return (
                          <option
                            key={status}
                            value={status}
                            disabled={!isAvailable || isCurrent}
                          >
                            {formatOrderStatusOption(status)}
                            {isCurrent
                              ? " (current)"
                              : isAvailable
                                ? ""
                                : " (not available)"}
                          </option>
                        );
                      })}
                    </select>
                    {transitions.length === 0 ? (
                      <p className="text-xs leading-5 text-muted">
                        No safe status transition is available for this order.
                      </p>
                    ) : (
                      <Button
                        disabled={!selectedStatus || actionId !== null}
                        onClick={() => onUpdate(order.id)}
                      >
                        {actionId === order.id ? "Updating..." : "Save status"}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CleanupSection({
  jobs,
  hasMore,
  filter,
  selectedJob,
  loadingDetailId,
  loadingMore,
  processingBatch,
  paginationError,
  action,
  notice,
  error,
  onFilterChange,
  onLoadMore,
  onProcessDueJobs,
  onSelectJob,
  onRequeue,
}: {
  jobs: ResourceState<CleanupJobResponse[]>;
  hasMore: boolean;
  filter: CleanupJobStatus | "";
  selectedJob: CleanupJobResponse | null;
  loadingDetailId: number | null;
  loadingMore: boolean;
  processingBatch: boolean;
  paginationError: string | null;
  action: number | null;
  notice: string | null;
  error: string | null;
  onFilterChange: (status: CleanupJobStatus | "") => void;
  onLoadMore: () => void;
  onProcessDueJobs: () => void;
  onSelectJob: (jobId: number) => void;
  onRequeue: (job: CleanupJobResponse) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-foreground">
            Product image cleanup
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
            Review image deletion jobs and retry exhausted failures. Images
            still in use are left untouched.
          </p>
        </div>
        <Button
          className="shrink-0"
          disabled={processingBatch || action !== null}
          onClick={onProcessDueJobs}
        >
          {processingBatch ? "Processing due jobs..." : "Process due jobs"}
        </Button>
      </div>
      {notice && (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900" role="status">
          {notice}
        </p>
      )}
      {error && <ErrorState title="Cleanup operation failed" message={error} />}
      <div className="max-w-xs">
        <label
          className="mb-2 block text-sm font-medium text-foreground"
          htmlFor="cleanup-status-filter"
        >
          Status
        </label>
        <select
          id="cleanup-status-filter"
          className="min-h-11 w-full rounded-xl border border-border bg-white px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          onChange={(event) =>
            onFilterChange(event.target.value as CleanupJobStatus | "")
          }
          value={filter}
        >
          {cleanupStatuses.map((status) => (
            <option key={status.value || "all"} value={status.value}>
              {status.label}
            </option>
          ))}
        </select>
      </div>
      {jobs.status === "loading" && (
        <LoadingIndicator label="Loading image cleanup jobs..." />
      )}
      {jobs.status === "error" && (
        <ErrorState title="Could not load cleanup jobs" message={jobs.message} />
      )}
      {jobs.status === "ready" && jobs.data.length === 0 && (
        <EmptyState
          title="No cleanup jobs found"
          description={
            filter
              ? "No jobs match this status."
              : "There are no image cleanup jobs to display."
          }
        />
      )}
      {jobs.status === "ready" && jobs.data.length > 0 && (
        <div className="space-y-3">
          {jobs.data.map((job) => (
            <div key={job.id} className="space-y-3">
              <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-foreground">
                      Job #{job.id}
                    </h3>
                    <StatusBadge status={job.status} />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                    <span>Attempts: {job.attempt_count}</span>
                    <span>Manual requeues: {job.manual_requeue_count}</span>
                    <span>Created: {formatDate(job.created_at)}</span>
                  </div>
                  {job.last_error_code && (
                    <p className="text-xs text-muted">
                      Last safe error code: {job.last_error_code}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    disabled={loadingDetailId !== null}
                    onClick={() => onSelectJob(job.id)}
                    variant="outline"
                  >
                    {loadingDetailId === job.id
                      ? "Loading..."
                      : selectedJob?.id === job.id
                        ? "Hide details"
                        : "View details"}
                  </Button>
                  {job.status === "failed" &&
                    job.attempt_count >= 8 &&
                    job.manual_requeue_count < 3 && (
                      <Button
                        disabled={action !== null || processingBatch}
                        onClick={() => onRequeue(job)}
                        variant="outline"
                      >
                        {action === job.id ? "Requeueing..." : "Requeue job"}
                      </Button>
                    )}
                </div>
              </Card>
              {loadingDetailId === job.id && (
                <LoadingIndicator label={`Loading details for cleanup job ${job.id}...`} />
              )}
              {selectedJob?.id === job.id && (
                <CleanupJobDetails job={selectedJob} />
              )}
            </div>
          ))}
          {paginationError && (
            <ErrorState title="Could not load more jobs" message={paginationError} />
          )}
          {hasMore && (
            <div className="flex justify-center">
              <Button
                disabled={loadingMore}
                onClick={onLoadMore}
                variant="outline"
              >
                {loadingMore ? "Loading..." : "Load more jobs"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CleanupJobDetails({ job }: { job: CleanupJobResponse }) {
  return (
    <Card className="space-y-5 border-brand/20 bg-soft/30 p-4 sm:p-5">
      <h3 className="font-semibold text-foreground">Job details</h3>
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <DetailField label="Public image ID" value={job.public_id} />
        <DetailField
          label="Next attempt"
          value={formatDate(job.next_attempt_at)}
        />
        <DetailField
          label="Lease expires"
          value={formatDate(job.lease_expires_at)}
        />
        <DetailField
          label="Completed"
          value={formatDate(job.completed_at)}
        />
      </dl>
      <div>
        <h4 className="font-semibold text-foreground">Requeue audit history</h4>
        {job.requeue_history.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            No manual requeue actions are recorded.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {job.requeue_history.map((entry, index) => (
              <li
                key={`${entry.requeued_at}-${index}`}
                className="rounded-xl bg-soft/60 px-4 py-3 text-sm"
              >
                <p className="font-medium text-foreground">
                  Requeued {formatDate(entry.requeued_at)}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Administrator{" "}
                  {entry.admin_user_id === null
                    ? "unavailable"
                    : `#${entry.admin_user_id}`}{" "}
                  | Previous attempts {entry.previous_attempt_count} | Previous
                  error {entry.previous_error_code ?? "none"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 break-words font-medium text-foreground">{value}</dd>
    </div>
  );
}
