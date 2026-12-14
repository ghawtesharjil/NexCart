import { describe, expect, it } from "vitest";

import { resolveApiBaseUrl } from "../src/lib/api/client";

describe("resolveApiBaseUrl", () => {
  it("uses the localhost default in development and test modes", () => {
    expect(
      resolveApiBaseUrl({
        runtimeMode: "development",
      }),
    ).toBe("http://localhost:8000");
    expect(
      resolveApiBaseUrl({
        runtimeMode: "test",
      }),
    ).toBe("http://localhost:8000");
  });

  it("accepts a configured HTTPS API URL in production", () => {
    expect(
      resolveApiBaseUrl({
        apiUrl: "https://api.example.com/",
        runtimeMode: "production",
      }),
    ).toBe("https://api.example.com");
  });

  it("rejects a missing or legacy-only URL outside local modes", () => {
    expect(() =>
      resolveApiBaseUrl({ runtimeMode: "production" }),
    ).toThrow("NEXT_PUBLIC_API_URL must be set");
    expect(() =>
      resolveApiBaseUrl({
        legacyApiBaseUrl: "https://api.example.com",
        runtimeMode: "production",
      }),
    ).toThrow("NEXT_PUBLIC_API_URL is required");
  });

  it("rejects localhost and insecure URLs outside local modes", () => {
    for (const apiUrl of [
      "http://localhost:8000",
      "http://127.0.0.1:8000",
      "http://127.0.0.2:8000",
      "http://0.0.0.0:8000",
      "http://[::1]:8000",
      "https://localhost:8000",
      "http://api.example.com",
    ]) {
      expect(() =>
        resolveApiBaseUrl({ apiUrl, runtimeMode: "production" }),
      ).toThrow();
    }
  });

  it("keeps the legacy URL fallback local-only", () => {
    expect(
      resolveApiBaseUrl({
        legacyApiBaseUrl: "http://127.0.0.1:8000/",
        runtimeMode: "development",
      }),
    ).toBe("http://127.0.0.1:8000");
  });
});
