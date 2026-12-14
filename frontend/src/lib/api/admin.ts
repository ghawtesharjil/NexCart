import { ApiError, apiClient } from "@/lib/api/client";
import {
  ADMIN_ENDPOINTS,
  ORDER_ENDPOINTS,
  PAYMENT_ENDPOINTS,
} from "@/lib/api/endpoints";
import type {
  AdminPaymentRefundResponse,
  CleanupBatchResponse,
  CleanupJobResponse,
} from "@/types/admin";
import type { AdminVendorResponse } from "@/types/vendor";
import type { OrderResponse, OrderStatusUpdate } from "@/types/order";

const MAX_CLEANUP_PAGE_SIZE = 100;

function requireArray<T>(value: T[] | undefined, resource: string): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`The admin service did not return a ${resource} list.`);
  }
  return value;
}

function requireObject<T>(
  value: T | undefined,
  resource: string,
): T {
  if (!value || typeof value !== "object") {
    throw new Error(`The admin service did not return ${resource} details.`);
  }
  return value;
}

export async function getAdminVendors(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<AdminVendorResponse[]> {
  return requireArray(
    await apiClient.get<AdminVendorResponse[]>(ADMIN_ENDPOINTS.vendors, {
      sessionActive,
      signal,
    }),
    "vendor",
  );
}

export async function decideAdminVendor(
  sessionActive: boolean,
  vendorId: number,
  decision: "approve" | "reject",
): Promise<AdminVendorResponse> {
  if (!Number.isSafeInteger(vendorId) || vendorId < 1) {
    throw new RangeError("Vendor ID must be a positive integer.");
  }

  return requireObject(
    await apiClient.patch<AdminVendorResponse>(
      ADMIN_ENDPOINTS.vendorDecision(vendorId, decision),
      undefined,
      { sessionActive },
    ),
    "vendor",
  );
}

export async function getAdminOrders(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<OrderResponse[]> {
  return requireArray(
    await apiClient.get<OrderResponse[]>(ORDER_ENDPOINTS.adminAll, {
      sessionActive,
      signal,
    }),
    "order",
  );
}

export async function updateAdminOrderStatus(
  sessionActive: boolean,
  orderId: number,
  update: OrderStatusUpdate,
): Promise<OrderResponse> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) {
    throw new RangeError("Order ID must be a positive integer.");
  }

  return requireObject(
    await apiClient.patch<OrderResponse>(
      ORDER_ENDPOINTS.adminStatus(orderId),
      update,
      { sessionActive },
    ),
    "order",
  );
}

export async function createAdminRefund(
  sessionActive: boolean,
  orderId: number,
): Promise<AdminPaymentRefundResponse> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) {
    throw new RangeError("Order ID must be a positive integer.");
  }

  return requireObject(
    await apiClient.post<AdminPaymentRefundResponse>(
      PAYMENT_ENDPOINTS.adminRefund(orderId),
      undefined,
      { sessionActive },
    ),
    "refund",
  );
}

export async function refreshAdminRefund(
  sessionActive: boolean,
  refundId: number,
): Promise<AdminPaymentRefundResponse> {
  if (!Number.isSafeInteger(refundId) || refundId < 1) {
    throw new RangeError("Refund ID must be a positive integer.");
  }

  return requireObject(
    await apiClient.post<AdminPaymentRefundResponse>(
      PAYMENT_ENDPOINTS.adminRefreshRefund(refundId),
      undefined,
      { sessionActive },
    ),
    "refund",
  );
}

export async function getAdminCleanupJobs(
  sessionActive: boolean,
  options: {
    limit?: number;
    offset?: number;
    status?: CleanupJobResponse["status"];
    signal?: AbortSignal;
  } = {},
): Promise<CleanupJobResponse[]> {
  const { limit = 50, offset = 0, signal, status } = options;
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_CLEANUP_PAGE_SIZE ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    throw new RangeError("Cleanup job pagination is invalid.");
  }

  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (status) {
    query.set("status", status);
  }

  return requireArray(
    await apiClient.get<CleanupJobResponse[]>(
      `${ADMIN_ENDPOINTS.cleanupJobs}?${query.toString()}`,
      { sessionActive, signal },
    ),
    "cleanup job",
  );
}

export async function getAdminCleanupJob(
  sessionActive: boolean,
  jobId: number,
): Promise<CleanupJobResponse> {
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    throw new RangeError("Cleanup job ID must be a positive integer.");
  }

  return requireObject(
    await apiClient.get<CleanupJobResponse>(
      ADMIN_ENDPOINTS.cleanupJob(jobId),
      { sessionActive },
    ),
    "cleanup job",
  );
}

export async function retryAdminCleanupJobs(
  sessionActive: boolean,
): Promise<CleanupBatchResponse> {
  return requireObject(
    await apiClient.post<CleanupBatchResponse>(
      ADMIN_ENDPOINTS.retryCleanupJobs,
      undefined,
      { sessionActive },
    ),
    "cleanup batch",
  );
}

export async function requeueAdminCleanupJob(
  sessionActive: boolean,
  jobId: number,
): Promise<CleanupJobResponse> {
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    throw new RangeError("Cleanup job ID must be a positive integer.");
  }

  return requireObject(
    await apiClient.post<CleanupJobResponse>(
      ADMIN_ENDPOINTS.requeueCleanupJob(jobId),
      undefined,
      { sessionActive },
    ),
    "cleanup job",
  );
}

export function getAdminApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your administrator session has expired. Sign in again.";
    }

    if (error.status === 403) {
      return "Administrator access is required for this operation.";
    }

    if (error.status >= 500) {
      return "The administration service is temporarily unavailable. Please try again.";
    }

    if (typeof error.detail === "string") {
      return error.detail;
    }
  }

  if (
    error instanceof Error &&
    error.message.includes("NEXT_PUBLIC_API_BASE_URL")
  ) {
    return "The backend address is not configured. Configure the frontend API URL before making requests.";
  }

  if (error instanceof TypeError) {
    return "Could not reach the administration service. Check your connection and try again.";
  }

  return error instanceof Error
    ? error.message
    : "The administration request could not be completed.";
}
