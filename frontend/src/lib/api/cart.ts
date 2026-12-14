import { ApiError, apiClient } from "@/lib/api/client";
import { CART_ENDPOINTS } from "@/lib/api/endpoints";
import type {
  CartItemAdd,
  CartItemUpdate,
  CartResponse,
} from "@/types/cart";

function requireCartResponse(
  response: CartResponse | undefined,
): CartResponse {
  if (!response || typeof response !== "object") {
    throw new Error("The cart service did not return a cart.");
  }

  return response;
}

export async function getCart(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<CartResponse> {
  return requireCartResponse(
    await apiClient.get<CartResponse>(CART_ENDPOINTS.current, {
      sessionActive,
      signal,
    }),
  );
}

export async function addCartItem(
  sessionActive: boolean,
  item: CartItemAdd,
  signal?: AbortSignal,
): Promise<CartResponse> {
  return requireCartResponse(
    await apiClient.post<CartResponse>(CART_ENDPOINTS.items, item, {
      sessionActive,
      signal,
    }),
  );
}

export async function updateCartItem(
  sessionActive: boolean,
  itemId: number,
  item: CartItemUpdate,
  signal?: AbortSignal,
): Promise<CartResponse> {
  return requireCartResponse(
    await apiClient.put<CartResponse>(
      CART_ENDPOINTS.itemById(itemId),
      item,
      { sessionActive, signal },
    ),
  );
}

export async function removeCartItem(
  sessionActive: boolean,
  itemId: number,
  signal?: AbortSignal,
): Promise<CartResponse> {
  return requireCartResponse(
    await apiClient.delete<CartResponse>(CART_ENDPOINTS.itemById(itemId), {
      sessionActive,
      signal,
    }),
  );
}

export async function clearCart(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<CartResponse> {
  return requireCartResponse(
    await apiClient.delete<CartResponse>(CART_ENDPOINTS.current, {
      sessionActive,
      signal,
    }),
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

export function getCartApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your customer session has expired. Please sign in again.";
    }

    if (error.status === 403) {
      return "An active customer account is required to use the cart.";
    }

    if (error.status >= 500) {
      return "The cart service is temporarily unavailable. Please try again shortly.";
    }

    if (typeof error.detail === "string") {
      return error.detail;
    }

    if (error.status === 422) {
      return (
        getValidationMessages(error.detail) ??
        "Check the cart quantity and try again."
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
    return "Could not reach the cart service. Check your connection and try again.";
  }

  return error instanceof Error
    ? error.message
    : "Unable to update the cart. Please try again.";
}
