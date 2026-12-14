import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "../src/lib/api/client";

describe("apiClient cookie authentication", () => {
  beforeEach(() => {
    document.cookie = "sarvify_csrf=; Max-Age=0; path=/";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.cookie = "sarvify_csrf=; Max-Age=0; path=/";
  });

  it("bootstraps CSRF and sends same-origin cookies without a bearer token", async () => {
    const csrfToken = "nonce.signature";
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        void init;
        if (String(input) === "/api/auth/csrf") {
          document.cookie = `sarvify_csrf=${csrfToken}; path=/`;
          return new Response('{"status":"ok"}', {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }

        return new Response('{"id":7,"role":"customer"}', {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await apiClient.post<{ id: number }>("/auth/login", {
      email: "customer@example.com",
      password: "example password",
    });

    expect(response?.id).toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [csrfUrl, csrfOptions] = fetchMock.mock.calls[0];
    expect(csrfUrl).toBe("/api/auth/csrf");
    expect(csrfOptions?.credentials).toBe("same-origin");
    expect(csrfOptions?.cache).toBe("no-store");
    const [loginUrl, loginOptions] = fetchMock.mock.calls[1];
    expect(loginUrl).toBe("/api/auth/login");
    expect(loginOptions?.credentials).toBe("same-origin");
    expect(loginOptions?.cache).toBe("no-store");
    const loginHeaders = new Headers(loginOptions?.headers);
    expect(loginHeaders.get("X-CSRF-Token")).toBe(csrfToken);
    expect(loginHeaders.get("Authorization")).toBeNull();
  });

  it("does not fetch a CSRF token for safe reads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.get("/auth/me");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/auth/me");
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe("same-origin");
  });
});
