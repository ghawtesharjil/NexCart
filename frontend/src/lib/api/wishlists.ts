import { apiClient, ApiError } from "@/lib/api/client";
import { WISHLIST_ENDPOINTS } from "@/lib/api/endpoints";
import type {
  WishlistDetail,
  WishlistMergeResponse,
  WishlistSummary,
} from "@/types/wishlist";

function requireResponse<T>(response: T | undefined): T {
  if (response === undefined) {
    throw new Error("The wishlist API returned an empty response.");
  }
  return response;
}

export function getWishlists(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<WishlistSummary[]> {
  return apiClient
    .get<WishlistSummary[]>(WISHLIST_ENDPOINTS.lists, {
      sessionActive,
      signal,
    })
    .then(requireResponse);
}

export function getWishlist(
  sessionActive: boolean,
  wishlistId: number,
  page = 1,
  pageSize = 24,
  signal?: AbortSignal,
): Promise<WishlistDetail> {
  const query = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  return apiClient
    .get<WishlistDetail>(
      `${WISHLIST_ENDPOINTS.list(wishlistId)}?${query.toString()}`,
      { sessionActive, signal },
    )
    .then(requireResponse);
}

export function createWishlist(
  sessionActive: boolean,
  name: string,
): Promise<WishlistSummary> {
  return apiClient
    .post<WishlistSummary>(WISHLIST_ENDPOINTS.lists, { name }, { sessionActive })
    .then(requireResponse);
}

export function renameWishlist(
  sessionActive: boolean,
  wishlistId: number,
  name: string,
): Promise<WishlistSummary> {
  return apiClient
    .patch<WishlistSummary>(
      WISHLIST_ENDPOINTS.list(wishlistId),
      { name },
      { sessionActive },
    )
    .then(requireResponse);
}

export async function deleteWishlist(
  sessionActive: boolean,
  wishlistId: number,
): Promise<void> {
  await apiClient.delete<void>(WISHLIST_ENDPOINTS.list(wishlistId), {
    sessionActive,
  });
}

export function addWishlistItem(
  sessionActive: boolean,
  wishlistId: number,
  productId: number,
): Promise<WishlistDetail> {
  return apiClient
    .post<WishlistDetail>(
      WISHLIST_ENDPOINTS.items(wishlistId),
      { product_id: productId },
      { sessionActive },
    )
    .then(requireResponse);
}

export async function removeWishlistItem(
  sessionActive: boolean,
  wishlistId: number,
  productId: number,
): Promise<void> {
  await apiClient.delete<void>(
    WISHLIST_ENDPOINTS.item(wishlistId, productId),
    { sessionActive },
  );
}

export function moveWishlistItem(
  sessionActive: boolean,
  wishlistId: number,
  productId: number,
  targetWishlistId: number,
): Promise<WishlistDetail> {
  return apiClient
    .post<WishlistDetail>(
      WISHLIST_ENDPOINTS.moveItem(wishlistId, productId),
      { target_wishlist_id: targetWishlistId },
      { sessionActive },
    )
    .then(requireResponse);
}

export function mergeGuestWishlist(
  sessionActive: boolean,
  productIds: number[],
  signal?: AbortSignal,
): Promise<WishlistMergeResponse> {
  return apiClient
    .post<WishlistMergeResponse>(
      WISHLIST_ENDPOINTS.mergeGuest,
      { product_ids: productIds },
      { sessionActive, signal },
    )
    .then(requireResponse);
}

export function getWishlistApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (typeof error.detail === "string" && error.detail.trim()) {
      return error.detail;
    }
    return error.message;
  }

  if (error instanceof TypeError) {
    return "Could not reach the wishlist service. Check your connection and try again.";
  }

  return error instanceof Error
    ? error.message
    : "The wishlist request failed. Please try again.";
}
