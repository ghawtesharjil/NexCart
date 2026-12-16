import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createProduct: vi.fn(),
  deleteProduct: vi.fn(),
  getMyProducts: vi.fn(),
  getAdminVendors: vi.fn(),
  getAdminOrders: vi.fn(),
  getAdminCleanupJobs: vi.fn(),
  apiDelete: vi.fn(),
}));

vi.mock("../src/components/products/product-image", () => ({
  ProductImage: ({ alt }: { alt: string }) => (
    <span aria-label={alt} role="img" />
  ),
}));

vi.mock("../src/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionActive: true,
    status: "authenticated",
    user: {
      id: 1,
      full_name: "Platform Admin",
      email: "admin@example.com",
      role: "admin",
      is_active: true,
      vendor_status: null,
      created_at: "2026-12-15T10:00:00Z",
    },
  }),
}));

vi.mock("../src/components/admin/commerce-management", () => ({
  CommerceManagement: () => <div>Commerce management</div>,
}));

vi.mock("../src/lib/api/admin", () => ({
  createAdminRefund: vi.fn(),
  decideAdminVendor: vi.fn(),
  getAdminApiErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : "Admin API error",
  getAdminCleanupJob: vi.fn(),
  getAdminCleanupJobs: mocks.getAdminCleanupJobs,
  getAdminOrders: mocks.getAdminOrders,
  getAdminVendors: mocks.getAdminVendors,
  refreshAdminRefund: vi.fn(),
  requeueAdminCleanupJob: vi.fn(),
  retryAdminCleanupJobs: vi.fn(),
  updateAdminOrderStatus: vi.fn(),
}));

vi.mock("../src/lib/api/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/lib/api/client")>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      delete: mocks.apiDelete,
    },
  };
});

vi.mock("../src/lib/api/products", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/lib/api/products")>();
  return {
    ...actual,
    createProduct: mocks.createProduct,
    deleteProduct: mocks.deleteProduct,
    getMyProducts: mocks.getMyProducts,
  };
});

import { AdminDashboard } from "../src/components/admin/admin-dashboard";
import type { ProductResponse } from "../src/types/product";

const existingProduct: ProductResponse = {
  id: 101,
  name: "Admin Test Item",
  description: "Added by admin",
  price: "499.00",
  stock: 5,
  category: "Accessories",
  vendor_id: null,
  image_url: null,
};

describe("AdminDashboard product management", () => {
  beforeEach(() => {
    mocks.getAdminVendors.mockResolvedValue([]);
    mocks.getAdminOrders.mockResolvedValue([]);
    mocks.getAdminCleanupJobs.mockResolvedValue([]);
    mocks.getMyProducts.mockResolvedValue([existingProduct]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("allows an admin to add and delete products from the Products tab", async () => {
    const createdProduct: ProductResponse = {
      id: 102,
      name: "Canvas Backpack",
      description: "Durable everyday pack",
      price: "1299.00",
      stock: 10,
      category: "Bags",
      vendor_id: null,
      image_url: null,
    };
    mocks.createProduct.mockResolvedValueOnce(createdProduct);
    mocks.deleteProduct.mockResolvedValueOnce({
      message: "Product deleted successfully",
      cleanup_warning: null,
    });

    render(<AdminDashboard />);

    fireEvent.click(screen.getByRole("tab", { name: "Products" }));
    await screen.findByText("Admin Test Item");

    fireEvent.click(screen.getByRole("button", { name: "Add product" }));
    fireEvent.change(screen.getByLabelText("Product name"), {
      target: { value: "Canvas Backpack" },
    });
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "Bags" },
    });
    fireEvent.change(screen.getByLabelText("Price"), {
      target: { value: "1299" },
    });
    fireEvent.change(screen.getByLabelText("Stock"), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText("Description (optional)"), {
      target: { value: "Durable everyday pack" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create product" }));

    await screen.findByText("Canvas Backpack");
    expect(mocks.createProduct).toHaveBeenCalledWith(true, {
      name: "Canvas Backpack",
      category: "Bags",
      price: 1299,
      stock: 10,
      description: "Durable everyday pack",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Delete Admin Test Item" }),
    );

    await waitFor(() => {
      expect(mocks.deleteProduct).toHaveBeenCalledWith(true, 101);
    });
    await waitFor(() => {
      expect(screen.queryByText("Admin Test Item")).toBeNull();
    });
    expect(screen.getByText("Product deleted successfully")).toBeTruthy();
  });

  it("validates productId and calls DELETE /products/{id} via deleteProduct", async () => {
    const actualProducts = await vi.importActual<
      typeof import("../src/lib/api/products")
    >("../src/lib/api/products");
    await expect(actualProducts.deleteProduct(true, 0)).rejects.toThrow(
      RangeError,
    );
    expect(mocks.apiDelete).not.toHaveBeenCalled();

    mocks.apiDelete.mockResolvedValueOnce({
      message: "Product deleted successfully",
      cleanup_warning: null,
    });
    await expect(actualProducts.deleteProduct(true, 101)).resolves.toEqual({
      message: "Product deleted successfully",
      cleanup_warning: null,
    });
    expect(mocks.apiDelete).toHaveBeenCalledWith("/products/101", {
      sessionActive: true,
    });
  });
});
