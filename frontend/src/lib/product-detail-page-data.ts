import { cache } from "react";
import { ApiError } from "@/lib/api/client";
import { getProductById } from "@/lib/api/products";
import type { ProductResponse } from "@/types/product";

export type ProductDetailPageData =
  | { status: "loaded"; product: ProductResponse }
  | { status: "not-found" }
  | { status: "error"; message: string };

export const getProductDetailPageData = cache(
  async (productId: number): Promise<ProductDetailPageData> => {
    try {
      return {
        status: "loaded",
        product: await getProductById(productId),
      };
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 404) {
        return { status: "not-found" };
      }

      return {
        status: "error",
        message:
          error instanceof ApiError && error.status >= 500
            ? "The product service is temporarily unavailable. Please try again shortly."
            : error instanceof TypeError
              ? "Could not reach the product service. Check your connection and try again."
              : "This product could not be loaded. Please try again.",
      };
    }
  },
);
