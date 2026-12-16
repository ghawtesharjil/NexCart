import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider, useAuth } from "../src/components/auth/auth-provider";
import { ApiError, apiClient } from "../src/lib/api/client";
import { AUTH_ENDPOINTS } from "../src/lib/api/endpoints";
import type { UserResponse } from "../src/types/auth";

vi.mock("../src/lib/api/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/lib/api/client")>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      get: vi.fn(),
      post: vi.fn(),
    },
  };
});

const customer: UserResponse = {
  id: 7,
  full_name: "Test Customer",
  email: "customer@example.com",
  role: "customer",
  is_active: true,
  vendor_status: null,
  created_at: "2026-12-14T10:00:00Z",
};

function AuthProbe() {
  const auth = useAuth();
  return (
    <div>
      <p>{auth.status}</p>
      <p>{String(auth.sessionActive)}</p>
      <p>{auth.user?.role}</p>
      <p>{auth.user?.full_name}</p>
      <button onClick={auth.signOut} type="button">
        Sign out
      </button>
      <button
        onClick={() =>
          auth.updateProfile({ ...customer, full_name: "Updated Customer" })
        }
        type="button"
      >
        Update profile
      </button>
    </div>
  );
}

describe("AuthProvider cookie sessions", () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
    vi.mocked(apiClient.post).mockReset();
    vi.mocked(apiClient.get).mockResolvedValue(customer);
    vi.mocked(apiClient.post).mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("rehydrates the profile through the cookie session without browser token storage", async () => {
    const storageRead = vi.spyOn(Storage.prototype, "getItem");
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await screen.findByText("authenticated");
    expect(screen.getByText("true")).toBeTruthy();
    expect(screen.getByText("customer")).toBeTruthy();
    expect(apiClient.get).toHaveBeenCalledWith(AUTH_ENDPOINTS.me);
    expect(storageRead).not.toHaveBeenCalled();
  });

  it("returns to unauthenticated state when the cookie session is expired", async () => {
    vi.mocked(apiClient.get).mockRejectedValue(
      new ApiError(401, "Authentication required", "Unauthorized"),
    );
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await screen.findByText("unauthenticated");
    expect(screen.getByText("false")).toBeTruthy();
  });

  it("does not request the session profile when no auth cookie is present", () => {
    render(
      <AuthProvider hasSessionCookie={false}>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByText("unauthenticated")).toBeTruthy();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it("clears local profile state and requests server logout", async () => {
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );
    await screen.findByText("authenticated");

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(screen.getByText("unauthenticated")).toBeTruthy();
    expect(apiClient.post).toHaveBeenCalledWith(AUTH_ENDPOINTS.logout);
  });

  it("updates the active account profile from the saved server response", async () => {
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );
    await screen.findByText("authenticated");

    fireEvent.click(screen.getByRole("button", { name: "Update profile" }));

    expect(screen.getByText("Updated Customer")).toBeTruthy();
  });
});
