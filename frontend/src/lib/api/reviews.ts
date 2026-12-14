import { apiClient } from "@/lib/api/client";
import { REVIEW_ENDPOINTS } from "@/lib/api/endpoints";
import type { ProductReview, ProductReviewList } from "@/types/phase6";

function requireReview(value: ProductReview | undefined): ProductReview {
  if (!value || typeof value !== "object") {
    throw new Error("The review service did not return review details.");
  }
  return value;
}

export async function getProductReviews(
  productId: number,
  options: { page?: number; pageSize?: number; signal?: AbortSignal } = {},
): Promise<ProductReviewList> {
  const { page = 1, pageSize = 10, signal } = options;
  const query = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  const response = await apiClient.get<ProductReviewList>(
    `${REVIEW_ENDPOINTS.product(productId)}?${query.toString()}`,
    { signal },
  );
  if (!response || !Array.isArray(response.items)) {
    throw new Error("The review service did not return a review list.");
  }
  return response;
}

export async function getMyProductReview(
  sessionActive: boolean,
  productId: number,
  signal?: AbortSignal,
): Promise<ProductReview | null> {
  const response = await apiClient.get<ProductReview | null>(
    REVIEW_ENDPOINTS.mine(productId),
    { sessionActive, signal },
  );
  if (response === undefined) {
    throw new Error("The review service returned an empty response.");
  }
  return response;
}

export async function createProductReview(
  sessionActive: boolean,
  review: { product_id: number; rating: number; body: string },
): Promise<ProductReview> {
  return requireReview(
    await apiClient.post<ProductReview>(
      REVIEW_ENDPOINTS.create,
      review,
      { sessionActive },
    ),
  );
}

export async function updateProductReview(
  sessionActive: boolean,
  reviewId: number,
  update: { rating?: number; body?: string },
): Promise<ProductReview> {
  return requireReview(
    await apiClient.patch<ProductReview>(
      REVIEW_ENDPOINTS.byId(reviewId),
      update,
      { sessionActive },
    ),
  );
}

export async function deleteProductReview(
  sessionActive: boolean,
  reviewId: number,
): Promise<void> {
  await apiClient.delete<void>(REVIEW_ENDPOINTS.byId(reviewId), {
    sessionActive,
  });
}
