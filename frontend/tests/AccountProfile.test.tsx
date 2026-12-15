import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  clearRecentOrder: vi.fn(),
  replace: vi.fn(),
  updateMyProfile: vi.fn(),
  updateProfile: vi.fn(),
  user: {
    id: 7,
    full_name: "Test Customer",
    email: "customer@example.com",
    role: "customer" as const,
    is_active: true,
    vendor_status: null,
    created_at: "2026-12-14T10:00:00Z",
  },
}));

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock("../src/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionActive: true,
    sessionMessage: null,
    signOut: vi.fn(),
    status: "authenticated",
    updateProfile: mocks.updateProfile,
    user: mocks.user,
  }),
}));
vi.mock("../src/components/orders/order-session-provider", () => ({
  useOrderSession: () => ({
    clearRecentOrder: mocks.clearRecentOrder,
  }),
}));
vi.mock("../src/lib/api/auth", () => ({
  getProfileUpdateErrorMessage: (error: Error) => error.message,
  updateMyProfile: mocks.updateMyProfile,
}));

import AccountPage from "../src/app/account/page";

describe("customer account profile editing", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("saves the name through the authenticated profile API and keeps email read-only", async () => {
    const updatedUser = { ...mocks.user, full_name: "Updated Customer" };
    mocks.updateMyProfile.mockResolvedValueOnce(updatedUser);
    render(<AccountPage />);

    const email = screen.getByRole("textbox", { name: "Email" });
    expect((email as HTMLInputElement).readOnly).toBe(true);

    fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), {
      target: { value: " Updated Customer " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));

    await screen.findByRole("status");
    expect(mocks.updateMyProfile).toHaveBeenCalledWith(true, {
      full_name: "Updated Customer",
    });
    expect(mocks.updateProfile).toHaveBeenCalledWith(updatedUser);
    expect(screen.getByText("Your profile has been updated.")).toBeTruthy();
  });

  it("shows a clear error and preserves the form when saving fails", async () => {
    mocks.updateMyProfile.mockRejectedValueOnce(new Error("Service unavailable."));
    render(<AccountPage />);

    fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), {
      target: { value: "Updated Customer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));

    await waitFor(() => {
      expect(screen.getByText("Service unavailable.")).toBeTruthy();
    });
    expect(
      (screen.getByRole("textbox", { name: "Full name" }) as HTMLInputElement)
        .value,
    ).toBe("Updated Customer");
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });
});
