import type { UserRole } from "@/types/auth";

const INTERNAL_ORIGIN = "https://sarvify.invalid";
const CUSTOMER_PATHS = [
  "/",
  "/products",
  "/cart",
  "/checkout",
  "/account",
  "/orders",
];

const AUTH_PATHS = new Set(["/login", "/register"]);

export function getRoleHome(role: UserRole): string {
  if (role === "vendor") {
    return "/vendor";
  }
  if (role === "admin") {
    return "/admin";
  }
  return "/products";
}

function isWithinPath(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`);
}

export function getSafeRelativePath(returnTo: string | null): string | null {
  if (
    !returnTo ||
    returnTo[0] !== "/" ||
    returnTo.startsWith("//") ||
    returnTo.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(returnTo)
  ) {
    return null;
  }

  let destination: URL;
  try {
    destination = new URL(returnTo, INTERNAL_ORIGIN);
  } catch {
    return null;
  }

  if (destination.origin !== INTERNAL_ORIGIN) {
    return null;
  }

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(destination.pathname);
  } catch {
    return null;
  }

  const normalizedPathname =
    decodedPathname.replace(/\/+$/, "").toLowerCase() || "/";
  if (AUTH_PATHS.has(normalizedPathname)) {
    return null;
  }

  return `${destination.pathname}${destination.search}${destination.hash}`;
}

export function getSafeReturnPath(
  returnTo: string | null,
  role: UserRole,
): string | null {
  const safePath = getSafeRelativePath(returnTo);
  if (!safePath) {
    return null;
  }

  const destination = new URL(safePath, INTERNAL_ORIGIN);
  const allowed =
    role === "vendor"
      ? isWithinPath(destination.pathname, "/vendor")
      : role === "admin"
        ? isWithinPath(destination.pathname, "/admin")
        : CUSTOMER_PATHS.some((path) =>
            path === "/"
              ? destination.pathname === path
              : isWithinPath(destination.pathname, path),
          );

  return allowed ? safePath : null;
}

export function getLoginPath(returnTo: string | null): string {
  const safePath = getSafeRelativePath(returnTo);
  return safePath
    ? `/login?returnTo=${encodeURIComponent(safePath)}`
    : "/login";
}

export function getRegistrationPath(returnTo: string | null): string {
  const safePath = getSafeRelativePath(returnTo);
  return safePath
    ? `/register?returnTo=${encodeURIComponent(safePath)}`
    : "/register";
}

export function getCurrentPathWithQuery(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function getPostLoginPath(
  role: UserRole,
  returnTo: string | null,
): string {
  return getSafeReturnPath(returnTo, role) ?? getRoleHome(role);
}
