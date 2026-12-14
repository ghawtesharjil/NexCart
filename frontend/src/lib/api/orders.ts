import { ApiError, apiClient } from "@/lib/api/client";
import { ORDER_ENDPOINTS } from "@/lib/api/endpoints";
import type {
  OrderCreate,
  OrderResponse,
  VendorOrderItemResponse,
  VendorOrderResponse,
} from "@/types/order";
import type { OrderTracking } from "@/types/phase6";

export const ORDER_CREATION_TIMEOUT_MS = 25_000;

function requireOrderResponse(
  response: OrderResponse | undefined,
): OrderResponse {
  if (!response || typeof response !== "object") {
    throw new Error("The order service did not return an order.");
  }

  return response;
}

function isNonnegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function isMoneyString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0
  );
}

function isVendorOrderItem(
  value: unknown,
): value is VendorOrderItemResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    isPositiveInteger(item.product_id) &&
    typeof item.product_name === "string" &&
    isPositiveInteger(item.quantity) &&
    isMoneyString(item.unit_price) &&
    isMoneyString(item.line_total) &&
    isNonnegativeInteger(item.units_sold) &&
    isNonnegativeInteger(item.delivered_quantity) &&
    isMoneyString(item.sales_revenue)
  );
}

function isVendorOrder(value: unknown): value is VendorOrderResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const order = value as Record<string, unknown>;
  return (
    isPositiveInteger(order.order_id) &&
    typeof order.created_at === "string" &&
    typeof order.status === "string" &&
    Array.isArray(order.items) &&
    order.items.every(isVendorOrderItem)
  );
}

export async function createOrder(
  sessionActive: boolean,
  order: OrderCreate,
): Promise<OrderResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    ORDER_CREATION_TIMEOUT_MS,
  );

  try {
    return requireOrderResponse(
      await apiClient.post<OrderResponse>(ORDER_ENDPOINTS.create, order, {
        sessionActive,
        signal: controller.signal,
      }),
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function getMyOrders(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<OrderResponse[]> {
  const orders = await apiClient.get<OrderResponse[]>(ORDER_ENDPOINTS.mine, {
    sessionActive,
    signal,
  });

  if (!Array.isArray(orders)) {
    throw new Error("The order service did not return an order list.");
  }

  return orders;
}

export async function getVendorOrders(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<VendorOrderResponse[]> {
  const orders = await apiClient.get<unknown>(ORDER_ENDPOINTS.vendorMy, {
    sessionActive,
    signal,
  });
  if (!Array.isArray(orders) || !orders.every(isVendorOrder)) {
    throw new Error("The vendor order service returned invalid order data.");
  }
  return orders;
}

export async function getOrderById(
  sessionActive: boolean,
  orderId: number,
  signal?: AbortSignal,
): Promise<OrderResponse> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) {
    throw new RangeError("Order ID must be a positive integer.");
  }
  return requireOrderResponse(
    await apiClient.get<OrderResponse>(ORDER_ENDPOINTS.byId(orderId), {
      sessionActive,
      signal,
    }),
  );
}

export async function getOrderTracking(
  sessionActive: boolean,
  orderId: number,
  signal?: AbortSignal,
): Promise<OrderTracking> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) {
    throw new RangeError("Order ID must be a positive integer.");
  }
  const tracking = await apiClient.get<OrderTracking>(
    `${ORDER_ENDPOINTS.byId(orderId)}/tracking`,
    { sessionActive, signal },
  );
  if (!tracking || !Array.isArray(tracking.events)) {
    throw new Error("The tracking service did not return order history.");
  }
  return tracking;
}

export async function cancelOrder(
  sessionActive: boolean,
  orderId: number,
): Promise<OrderResponse> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) {
    throw new RangeError("Order ID must be a positive integer.");
  }

  return requireOrderResponse(
    await apiClient.post<OrderResponse>(
      ORDER_ENDPOINTS.cancel(orderId),
      undefined,
      { sessionActive },
    ),
  );
}

function getValidationMessages(detail: unknown): string | undefined {
  if (!Array.isArray(detail)) {
    return undefined;
  }

  const messages = detail.flatMap((issue: unknown) => {
    if (
      typeof issue !== "object" ||
      issue === null ||
      !("msg" in issue) ||
      typeof issue.msg !== "string"
    ) {
      return [];
    }

    return [issue.msg];
  });

  return messages.length > 0 ? messages.join(" ") : undefined;
}

export function getOrderApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your customer session has expired. Please sign in again.";
    }

    if (error.status === 403) {
      return "An active customer account is required to access orders.";
    }

    if (error.status >= 500) {
      return "The order service is temporarily unavailable. Please try again later.";
    }

    if (typeof error.detail === "string") {
      return error.detail;
    }

    if (error.status === 422) {
      return (
        getValidationMessages(error.detail) ??
        "Check the submitted information and try again."
      );
    }

    return error.message;
  }

  if (
    error instanceof Error &&
    error.message.includes("NEXT_PUBLIC_API_BASE_URL")
  ) {
    return "The backend address is not configured. Set NEXT_PUBLIC_API_BASE_URL in frontend/.env.local and restart the frontend.";
  }

  if (error instanceof TypeError) {
    return "Could not reach the order service. Check your connection and try again.";
  }

  return error instanceof Error
    ? error.message
    : "Unable to load order information.";
}

export function isAmbiguousOrderSubmissionError(error: unknown): boolean {
  return (
    !(error instanceof ApiError) ||
    error.status < 400 ||
    error.status >= 500
  );
}

export function getAmbiguousOrderSubmissionMessage(): string {
  return "We could not confirm whether your order was created. Check My Orders before trying again; do not submit this order again until you have checked.";
}
