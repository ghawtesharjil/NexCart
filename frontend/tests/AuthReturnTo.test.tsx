import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  replace: vi.fn(),
  returnTo: null as string | null,
  role: "customer" as "customer" | "vendor" | "admin",
}));

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace }),
  useSearchParams: () =>
    new URLSearchParams(
      navigation.returnTo
        ? `returnTo=${encodeURIComponent(navigation.returnTo)}`
        : "",
    ),
}));
vi.mock("../src/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionMessage: null,
    signIn: vi.fn(),
    status: "authenticated",
    user: { role: navigation.role },
  }),
}));

import LoginPage from "../src/app/login/page";

describe("login returnTo routing", () => {
  beforeEach(() => {
    navigation.replace.mockReset();
    navigation.returnTo = null;
    navigation.role = "customer";
  });

  afterEach(() => cleanup());

  it.each([
    ["/cart", "customer", "/cart"],
    ["/checkout?step=address", "customer", "/checkout?step=address"],
    ["https://evil.com", "customer", "/products"],
    ["//evil.com", "customer", "/products"],
    ["/\\evil.com", "customer", "/products"],
    [null, "customer", "/products"],
    ["/cart", "vendor", "/vendor"],
  ] as const)(
    "routes returnTo %s for %s accounts to %s",
    async (returnTo, role, expectedPath) => {
      navigation.returnTo = returnTo;
      navigation.role = role;

      render(<LoginPage />);

      await waitFor(() => {
        expect(navigation.replace).toHaveBeenCalledWith(expectedPath);
      });
    },
  );
});
