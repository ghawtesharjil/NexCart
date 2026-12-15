import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import PrivacyPage from "../src/app/privacy/page";
import ReturnsPolicyPage from "../src/app/returns-policy/page";
import ShippingPolicyPage from "../src/app/shipping/page";
import TermsPage from "../src/app/terms/page";
import RegisterPage from "../src/app/register/page";
import { SiteFooter } from "../src/components/layout/site-footer";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("returnTo=%2Fcart"),
}));

describe("customer policy routes and links", () => {
  afterEach(() => cleanup());

  it.each([
    [TermsPage, "Terms of Service", /Thane, Maharashtra/],
    [PrivacyPage, "Privacy Policy", /account closure or personal-data deletion/],
    [ShippingPolicyPage, "Shipping & Delivery Policy", /₹49/],
    [ReturnsPolicyPage, "Returns, Refunds & Payments", /5–7 business days/],
  ])("renders the %s policy route", (Page, title, policyDetail) => {
    render(<Page />);

    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(screen.getByText(policyDetail)).toBeTruthy();
  });

  it("links all customer policies from the footer", () => {
    render(<SiteFooter />);

    for (const [label, href] of [
      ["Terms of Service", "/terms"],
      ["Privacy Policy", "/privacy"],
      ["Shipping & Delivery", "/shipping"],
      ["Returns, Refunds & Payments", "/returns-policy"],
    ]) {
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(
        href,
      );
    }
    expect(
      screen.getByRole("link", { name: "Contact Support" }).getAttribute("href"),
    ).toBe("mailto:support@sarvify.in");
  });

  it("does not promise carrier tracking or an unverified delivery estimate", () => {
    render(<ShippingPolicyPage />);

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Delivery updates and order status",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/does not currently provide carrier tracking or a delivery ETA/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/internal fulfillment stages and does not show live carrier movement/i),
    ).toBeTruthy();
    expect(screen.queryByText(/estimated delivery times depend/i)).toBeNull();
  });

  it("shows policy review links on signup without requiring a checkbox", () => {
    render(<RegisterPage />);

    expect(screen.getByRole("link", { name: "Login" }).getAttribute("href")).toBe(
      "/login?returnTo=%2Fcart",
    );
    expect(screen.getByText(/By continuing, you agree to our/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    for (const [label, href] of [
      ["Terms of Service", "/terms"],
      ["Privacy Policy", "/privacy"],
      ["Shipping & Delivery", "/shipping"],
      ["Returns, Refunds & Payments", "/returns-policy"],
    ]) {
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(
        href,
      );
    }
  });
});
