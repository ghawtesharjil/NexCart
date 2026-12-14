"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { getLoginPath, getRoleHome } from "@/lib/auth/redirects";
import type { UserRole } from "@/types/auth";

interface RoleGuardProps {
  role: UserRole;
  requireApprovedVendor?: boolean;
  children: ReactNode;
}

export function RoleGuard({
  children,
  requireApprovedVendor = false,
  role,
}: RoleGuardProps) {
  const auth = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (auth.status === "unauthenticated" && !auth.accountUnavailable) {
      const returnTo = [
        pathname || "/",
        window.location.search,
        window.location.hash,
      ].join("");
      router.replace(getLoginPath(returnTo));
      return;
    }

    if (auth.status !== "authenticated" || !auth.user) {
      return;
    }

    if (auth.user.role !== role) {
      router.replace(getRoleHome(auth.user.role));
      return;
    }

    if (
      requireApprovedVendor &&
      auth.user.role === "vendor" &&
      auth.user.vendor_status === "pending"
    ) {
      router.replace("/vendor/pending");
    } else if (
      requireApprovedVendor &&
      auth.user.role === "vendor" &&
      auth.user.vendor_status === "rejected"
    ) {
      router.replace("/vendor/rejected");
    }
  }, [
    auth.accountUnavailable,
    auth.status,
    auth.user,
    pathname,
    requireApprovedVendor,
    role,
    router,
  ]);

  if (auth.accountUnavailable) {
    return (
      <Card className="mx-auto my-12 grid max-w-2xl gap-5 p-7 sm:p-10">
        <ErrorState
          title="Account unavailable"
          message={
            auth.sessionMessage ??
            "This account is inactive and cannot access protected pages."
          }
        />
        <Link
          href={getLoginPath(pathname)}
          className="inline-flex min-h-11 items-center justify-center justify-self-start rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Return to sign in
        </Link>
      </Card>
    );
  }

  if (auth.status === "loading") {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <LoadingIndicator label="Restoring your account session…" />
      </div>
    );
  }

  if (auth.status === "error") {
    return (
      <div className="mx-auto my-12 grid max-w-2xl gap-5">
        <ErrorState
          title="Your session could not be verified"
          message={
            auth.sessionMessage ??
            "Check your connection, then sign in again."
          }
        />
        <Link
          href={getLoginPath(pathname)}
          className="inline-flex min-h-11 items-center justify-center justify-self-start rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  if (auth.status === "unauthenticated") {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <LoadingIndicator label="Redirecting to sign in…" />
      </div>
    );
  }

  if (
    auth.status !== "authenticated" ||
    !auth.user ||
    auth.user.role !== role
  ) {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <LoadingIndicator label="Opening your account area…" />
      </div>
    );
  }

  if (!auth.user.is_active) {
    return (
      <div className="mx-auto my-12 max-w-2xl">
        <ErrorState
          title="Account unavailable"
          message="This account is inactive and cannot access protected pages."
        />
      </div>
    );
  }

  if (requireApprovedVendor && auth.user.vendor_status !== "approved") {
    if (
      auth.user.vendor_status === "pending" ||
      auth.user.vendor_status === "rejected"
    ) {
      return (
        <div className="flex min-h-64 items-center justify-center">
          <LoadingIndicator label="Opening your vendor status page…" />
        </div>
      );
    }

    return (
      <div className="mx-auto my-12 max-w-2xl">
        <ErrorState
          title="Vendor status unavailable"
          message="The backend did not return an approved vendor status. Contact support for assistance."
        />
      </div>
    );
  }

  return children;
}
