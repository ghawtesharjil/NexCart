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
  accessToken: string,
  signal?: AbortSignal,
): Promise<WishlistSummary[]> {
  return apiClient
    .get<WishlistSummary[]>(WISHLIST_ENDPOINTS.lists, {
      accessToken,
      signal,
    })
    .then(requireResponse);
}

export function getWishlist(
  accessToken: string,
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
      { accessToken, signal },
    )
    .then(requireResponse);
}

export function createWishlist(
  accessToken: string,
  name: string,
): Promise<WishlistSummary> {
  return apiClient
    .post<WishlistSummary>(WISHLIST_ENDPOINTS.lists, { name }, { accessToken })
    .then(requireResponse);
}

export function renameWishlist(
  accessToken: string,
  wishlistId: number,
  name: string,
): Promise<WishlistSummary> {
  return apiClient
    .patch<WishlistSummary>(
      WISHLIST_ENDPOINTS.list(wishlistId),
      { name },
      { accessToken },
    )
    .then(requireResponse);
}

export async function deleteWishlist(
  accessToken: string,
  wishlistId: number,
): Promise<void> {
  await apiClient.delete<void>(WISHLIST_ENDPOINTS.list(wishlistId), {
    accessToken,
  });
}

export function addWishlistItem(
  accessToken: string,
  wishlistId: number,
  productId: number,
): Promise<WishlistDetail> {
  return apiClient
    .post<WishlistDetail>(
      WISHLIST_ENDPOINTS.items(wishlistId),
      { product_id: productId },
      { accessToken },
    )
    .then(requireResponse);
}

export async function removeWishlistItem(
  accessToken: string,
  wishlistId: number,
  productId: number,
): Promise<void> {
  await apiClient.delete<void>(
    WISHLIST_ENDPOINTS.item(wishlistId, productId),
    { accessToken },
  );
}

export function moveWishlistItem(
  accessToken: string,
  wishlistId: number,
  productId: number,
  targetWishlistId: number,
): Promise<WishlistDetail> {
  return apiClient
    .post<WishlistDetail>(
      WISHLIST_ENDPOINTS.moveItem(wishlistId, productId),
      { target_wishlist_id: targetWishlistId },
      { accessToken },
    )
    .then(requireResponse);
}

export function mergeGuestWishlist(
  accessToken: string,
  productIds: number[],
  signal?: AbortSignal,
): Promise<WishlistMergeResponse> {
  return apiClient
    .post<WishlistMergeResponse>(
      WISHLIST_ENDPOINTS.mergeGuest,
      { product_ids: productIds },
      { accessToken, signal },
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
