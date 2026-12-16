import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiClient } from "../src/lib/api/client";
import {
  getProductApiErrorMessage,
  getProductById,
} from "../src/lib/api/products";
import type { ProductResponse } from "../src/types/product";

vi.mock("../src/lib/api/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/lib/api/client")>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      get: vi.fn(),
    },
  };
});

const product: ProductResponse = {
  id: 13,
  name: "Product 13",
  description: null,
  price: 250,
  stock: 3,
  category: "Accessories",
  vendor_id: null,
  image_url: null,
};

describe("getProductById transient retries", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(apiClient.get).mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("retries network and server failures with backoff", async () => {
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new TypeError("Network unavailable"))
      .mockRejectedValueOnce(new ApiError(503, undefined, "Unavailable"))
      .mockResolvedValueOnce(product);

    const request = getProductById(13);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(300);
    await vi.advanceTimersByTimeAsync(900);

    await expect(request).resolves.toEqual(product);
    expect(apiClient.get).toHaveBeenCalledTimes(3);
  });

  it("does not retry a not-found response", async () => {
    const notFound = new ApiError(404, undefined, "Not found");
    vi.mocked(apiClient.get).mockRejectedValueOnce(notFound);

    await expect(getProductById(13)).rejects.toBe(notFound);
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retries and normalizes plain fetch-request errors", async () => {
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error("Fetch request failed"))
      .mockResolvedValueOnce(product);

    const request = getProductById(13);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(300);

    await expect(request).resolves.toEqual(product);
    expect(apiClient.get).toHaveBeenCalledTimes(2);
    expect(getProductApiErrorMessage(new Error("Fetch request failed"))).toBe(
      "Could not reach the product service. Check your connection and try again.",
    );
  });
});
