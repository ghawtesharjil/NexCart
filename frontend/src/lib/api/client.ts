export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiRequestOptions {
  method?: HttpMethod;
  body?: unknown;
  accessToken?: string;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

export interface ApiCallOptions {
  accessToken?: string;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

export interface ApiUploadOptions extends ApiCallOptions {
  onUploadProgress?: (percentage: number) => void;
}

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

function getApiBaseUrl(): string {
  const configuredUrl =
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim();

  if (!configuredUrl) {
    throw new Error(
      "NEXT_PUBLIC_API_URL is not set. Copy .env.example to .env.local and configure the backend URL before making API requests.",
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(configuredUrl);
  } catch {
    throw new Error(
      "NEXT_PUBLIC_API_URL must be an absolute URL, such as http://127.0.0.1:8000.",
    );
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_API_URL must use HTTP or HTTPS.");
  }

  return configuredUrl.replace(/\/+$/, "");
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
  const { accessToken, body, headers: requestHeaders, method = "GET", signal } =
    options;
  const headers = new Headers(requestHeaders);
  headers.set("Accept", "application/json");

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${getApiBaseUrl()}${normalizedPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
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
  const { accessToken, headers: requestHeaders, onUploadProgress, signal } =
    options;
  const headers = new Headers(requestHeaders);
  headers.set("Accept", "application/json");

  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;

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
