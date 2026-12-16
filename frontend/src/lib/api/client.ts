import { AUTH_ENDPOINTS } from "@/lib/api/endpoints";
import { resolveApiBaseUrl } from "./url-config";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiRequestOptions {
  method?: HttpMethod;
  body?: unknown;
  sessionActive?: boolean;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

export interface ApiCallOptions {
  sessionActive?: boolean;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

export interface ApiUploadOptions extends ApiCallOptions {
  onUploadProgress?: (percentage: number) => void;
}

export { resolveApiBaseUrl };
export type { ApiBaseUrlConfig } from "./url-config";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(status: number, detail: unknown, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

// Server fetch cannot resolve the browser-relative /api URL; use the backend URL there.
const API_BASE_URL =
  typeof window === "undefined"
    ? resolveApiBaseUrl({
        apiUrl: process.env.NEXT_PUBLIC_API_URL,
        legacyApiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
        runtimeMode: process.env.NODE_ENV ?? "",
      })
    : "/api";
const CSRF_COOKIE_NAME = "sarvify_csrf";

function getCsrfCookieValue(): string | null {
  if (typeof document === "undefined") {
    return null;
  }

  const cookiePrefix = `${CSRF_COOKIE_NAME}=`;
  const csrfCookie = document.cookie
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(cookiePrefix));

  if (!csrfCookie) {
    return null;
  }

  return decodeURIComponent(csrfCookie.slice(cookiePrefix.length));
}

async function getCsrfToken(): Promise<string> {
  const existingToken = getCsrfCookieValue();
  if (existingToken) {
    return existingToken;
  }

  const response = await fetch(`${API_BASE_URL}${AUTH_ENDPOINTS.csrf}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new ApiError(
      response.status,
      undefined,
      "Unable to initialize request security. Reload the page and try again.",
    );
  }

  const token = getCsrfCookieValue();
  if (!token) {
    throw new Error("The API did not set a CSRF cookie.");
  }
  return token;
}

function getErrorMessage(detail: unknown, statusText: string): string {
  if (typeof detail === "string") {
    return detail;
  }

  if (detail !== undefined) {
    return JSON.stringify(detail);
  }

  return statusText || "The API request failed.";
}

async function readResponse(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }

  const responseText = await response.text();
  if (!responseText) {
    return undefined;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("json")) {
    return responseText;
  }

  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    throw new ApiError(
      response.status,
      undefined,
      "The API returned an invalid JSON response.",
    );
  }
}

async function request<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T | undefined> {
  const {
    body,
    headers: requestHeaders,
    method = "GET",
    sessionActive,
    signal,
  } =
    options;
  if (sessionActive === false) {
    throw new ApiError(401, undefined, "An authenticated session is required.");
  }
  const headers = new Headers(requestHeaders);
  headers.set("Accept", "application/json");

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (method !== "GET") {
    headers.set("X-CSRF-Token", await getCsrfToken());
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    credentials: "same-origin",
    cache: "no-store",
  });

  const responseData = await readResponse(response);
  if (!response.ok) {
    const detail =
      typeof responseData === "object" &&
      responseData !== null &&
      "detail" in responseData
        ? responseData.detail
        : responseData;

    throw new ApiError(
      response.status,
      detail,
      getErrorMessage(detail, response.statusText),
    );
  }

  return responseData as T | undefined;
}

async function upload<T>(
  path: string,
  body: FormData,
  options: ApiUploadOptions = {},
): Promise<T | undefined> {
  const {
    headers: requestHeaders,
    onUploadProgress,
    sessionActive,
    signal,
  } =
    options;
  if (sessionActive === false) {
    throw new ApiError(401, undefined, "An authenticated session is required.");
  }
  const headers = new Headers(requestHeaders);
  headers.set("Accept", "application/json");

  headers.set("X-CSRF-Token", await getCsrfToken());

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${API_BASE_URL}${normalizedPath}`;

  return new Promise<T | undefined>((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const cleanup = () => {
      signal?.removeEventListener("abort", abortRequest);
    };
    const abortRequest = () => xhr.abort();

    if (signal?.aborted) {
      reject(new DOMException("The request was aborted.", "AbortError"));
      return;
    }

    xhr.open("POST", url);
    xhr.withCredentials = true;
    headers.forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onUploadProgress?.(
          Math.min(100, Math.round((event.loaded / event.total) * 100)),
        );
      }
    });
    xhr.addEventListener("load", () => {
      cleanup();

      const responseText = xhr.responseText;
      const contentType = xhr.getResponseHeader("content-type") ?? "";
      let responseData: unknown;

      if (responseText) {
        if (contentType.toLowerCase().includes("json")) {
          try {
            responseData = JSON.parse(responseText) as unknown;
          } catch {
            reject(
              new ApiError(
                xhr.status,
                undefined,
                "The API returned an invalid JSON response.",
              ),
            );
            return;
          }
        } else {
          responseData = responseText;
        }
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        const detail =
          typeof responseData === "object" &&
          responseData !== null &&
          "detail" in responseData
            ? responseData.detail
            : responseData;

        reject(
          new ApiError(
            xhr.status,
            detail,
            getErrorMessage(detail, xhr.statusText),
          ),
        );
        return;
      }

      resolve(responseData as T | undefined);
    });
    xhr.addEventListener("error", () => {
      cleanup();
      reject(new TypeError("Could not reach the API service."));
    });
    xhr.addEventListener("abort", () => {
      cleanup();
      reject(new DOMException("The request was aborted.", "AbortError"));
    });
    signal?.addEventListener("abort", abortRequest, { once: true });
    xhr.send(body);
  });
}

export const apiClient = {
  request,
  get<T>(path: string, options?: ApiCallOptions) {
    return request<T>(path, { ...options, method: "GET" });
  },
  post<T>(path: string, body?: unknown, options?: ApiCallOptions) {
    return request<T>(path, { ...options, method: "POST", body });
  },
  put<T>(path: string, body?: unknown, options?: ApiCallOptions) {
    return request<T>(path, { ...options, method: "PUT", body });
  },
  patch<T>(path: string, body?: unknown, options?: ApiCallOptions) {
    return request<T>(path, { ...options, method: "PATCH", body });
  },
  delete<T>(path: string, options?: ApiRequestOptions) {
    return request<T>(path, { ...options, method: "DELETE" });
  },
  postForm<T>(path: string, body: FormData, options?: ApiUploadOptions) {
    return upload<T>(path, body, options);
  },
};
