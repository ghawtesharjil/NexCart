export interface ApiBaseUrlConfig {
  apiUrl?: string;
  legacyApiBaseUrl?: string;
  runtimeMode: string;
}

function isLocalHost(hostname: string): boolean {
  const normalizedHostname = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const ipv4Parts = normalizedHostname.split(".");
  const isLoopbackIpv4 =
    ipv4Parts.length === 4 &&
    ipv4Parts.every(
      (part) => /^\d+$/.test(part) && Number(part) >= 0 && Number(part) <= 255,
    ) &&
    Number(ipv4Parts[0]) === 127;

  return (
    normalizedHostname === "localhost" ||
    normalizedHostname.endsWith(".localhost") ||
    isLoopbackIpv4 ||
    normalizedHostname === "0.0.0.0" ||
    normalizedHostname === "::" ||
    normalizedHostname === "::1"
  );
}

export function resolveApiBaseUrl({
  apiUrl,
  legacyApiBaseUrl,
  runtimeMode,
}: ApiBaseUrlConfig): string {
  const isLocalMode = runtimeMode === "development" || runtimeMode === "test";
  let configuredUrl = apiUrl?.trim();

  if (!configuredUrl && legacyApiBaseUrl?.trim()) {
    if (!isLocalMode) {
      throw new Error(
        "NEXT_PUBLIC_API_URL is required outside local development; " +
          "NEXT_PUBLIC_API_BASE_URL is supported only as a local fallback.",
      );
    }
    configuredUrl = legacyApiBaseUrl.trim();
  }

  if (!configuredUrl) {
    if (!isLocalMode) {
      throw new Error(
        "NEXT_PUBLIC_API_URL must be set for production and non-local builds.",
      );
    }
    configuredUrl = "http://localhost:8000";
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

  if (
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error(
      "NEXT_PUBLIC_API_URL must not contain credentials, a query, or a fragment.",
    );
  }

  if (!isLocalMode) {
    if (parsedUrl.protocol !== "https:") {
      throw new Error(
        "NEXT_PUBLIC_API_URL must use HTTPS outside local development.",
      );
    }
    if (isLocalHost(parsedUrl.hostname)) {
      throw new Error(
        "NEXT_PUBLIC_API_URL cannot point to localhost outside local development.",
      );
    }
  }

  return configuredUrl.replace(/\/+$/, "");
}
