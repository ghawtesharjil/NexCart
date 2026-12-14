"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ErrorState } from "@/components/ui/error-state";

interface VendorStatusPageProps {
  status: "pending" | "rejected";
}

export function VendorStatusPage({ status }: VendorStatusPageProps) {
  const { status: authStatus, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (authStatus !== "authenticated" || user?.role !== "vendor") {
      return;
    }

    if (user.vendor_status === "approved") {
      router.replace("/vendor/dashboard");
    } else if (
      user.vendor_status === "pending" ||
      user.vendor_status === "rejected"
    ) {
      if (user.vendor_status !== status) {
        router.replace(`/vendor/${user.vendor_status}`);
      }
    }
  }, [authStatus, router, status, user]);

  if (
    authStatus !== "authenticated" ||
    user?.role !== "vendor" ||
    user.vendor_status !== status
  ) {
    if (
      authStatus === "authenticated" &&
      user?.role === "vendor" &&
      user.vendor_status !== "approved" &&
      user.vendor_status !== "pending" &&
      user.vendor_status !== "rejected"
    ) {
      return (
        <Container className="max-w-3xl">
          <ErrorState
            title="Vendor status unavailable"
            message="The backend did not return a valid vendor approval status. Contact support for assistance."
          />
        </Container>
      );
    }

    return (
      <Container className="max-w-3xl">
        <Card className="p-7 sm:p-10">
          <LoadingIndicator label="Checking your vendor status…" />
        </Card>
      </Container>
    );
  }

  const statusText: Record<"pending" | "rejected", string> = {
    pending: "Your vendor application is awaiting admin approval.",
    rejected:
      "Your vendor application was rejected. You can update your profile and contact the admin team for review.",
  };

  return (
    <Container className="max-w-3xl">
      <Card className="grid gap-6 p-7 sm:p-10">
        {status === "pending" ? (
          <div
            role="status"
            className="rounded-2xl border border-brand/20 bg-brand-soft p-5"
          >
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Approval pending
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
              Your vendor account is under review
            </h1>
            <p className="mt-3 leading-7 text-muted">{statusText.pending}</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-amber-800">
              Application rejected
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
              Update your vendor profile
            </h1>
            <p className="mt-3 leading-7 text-muted">{statusText.rejected}</p>
          </div>
        )}

        <p className="leading-7 text-muted">
          Product and order management is available only to approved, active
          vendors.
        </p>

        <Link
          href="/vendor/profile"
          className="inline-flex min-h-11 items-center justify-center justify-self-start rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {status === "pending" ? "Complete vendor profile" : "Edit vendor profile"}
        </Link>
      </Card>
    </Container>
  );
}
