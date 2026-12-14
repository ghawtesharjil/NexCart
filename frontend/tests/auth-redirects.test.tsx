import { describe, expect, it } from "vitest";
import {
  getLoginPath,
  getPostLoginPath,
  getRegistrationPath,
  getSafeRelativePath,
  getSafeReturnPath,
} from "../src/lib/auth/redirects";

describe("safe authentication redirects", () => {
  it("preserves valid relative destinations and their query strings", () => {
    expect(getSafeRelativePath("/cart")).toBe("/cart");
    expect(getSafeRelativePath("/checkout?step=address")).toBe(
      "/checkout?step=address",
    );
    expect(getLoginPath("/checkout?step=address")).toBe(
      "/login?returnTo=%2Fcheckout%3Fstep%3Daddress",
    );
    expect(getRegistrationPath("/cart")).toBe(
      "/register?returnTo=%2Fcart",
    );
    expect(
      getPostLoginPath("customer", "/checkout?step=address"),
    ).toBe("/checkout?step=address");
  });

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "/login",
    "/login?returnTo=/cart",
    "/register/",
  ])("rejects unsafe or looping destination %s", (returnTo) => {
    expect(getSafeRelativePath(returnTo)).toBeNull();
    expect(getLoginPath(returnTo)).toBe("/login");
  });

  it("keeps role-specific defaults when no allowed destination is supplied", () => {
    expect(getPostLoginPath("customer", null)).toBe("/products");
    expect(getPostLoginPath("vendor", "/cart")).toBe("/vendor");
    expect(getPostLoginPath("admin", "/checkout")).toBe("/admin");
    expect(getSafeReturnPath("/vendor/products", "vendor")).toBe(
      "/vendor/products",
    );
  });
});
