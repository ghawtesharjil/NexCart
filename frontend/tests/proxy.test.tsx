import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { proxy } from "../src/proxy";

describe("Content Security Policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows Razorpay telemetry without widening other source directives", () => {
    vi.stubEnv("NODE_ENV", "production");

    const response = proxy(new NextRequest("http://localhost:3000/"));
    const policy = response.headers.get("Content-Security-Policy");
    expect(policy).not.toBeNull();
    const connectDirective = policy
      ?.split("; ")
      .find((directive) => directive.startsWith("connect-src "));

    expect(connectDirective).toBe(
      "connect-src 'self' https://api.razorpay.com " +
        "https://checkout.razorpay.com https://lumberjack.razorpay.com",
    );
    expect(policy).toContain(
      "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
    );
    expect(policy).not.toContain("*.razorpay.com");
  });
});
