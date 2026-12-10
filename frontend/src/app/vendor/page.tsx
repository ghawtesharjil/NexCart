"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { RoleGuard } from "@/components/auth/role-guard";
import { useAuth } from "@/components/auth/auth-provider";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";

function VendorEntryContent() {
  const { status, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status !== "authenticated" || user?.role !== "vendor") {
      return;
    }

    if (user.vendor_status === "approved") {
      router.replace("/vendor/dashboard");
    } else if (user.vendor_status === "pending") {
      router.replace("/vendor/pending");
    } else if (user.vendor_status === "rejected") {
      router.replace("/vendor/rejected");
    }
  }, [router, status, user]);

  if (status === "authenticated" && user?.role === "vendor" && !user.vendor_status) {
    return (
      <Container className="max-w-3xl">
        <ErrorState
          title="Vendor status unavailable"
          message="The backend did not return a vendor approval status. Contact support for assistance."
        />
      </Container>
    );
  }

  return (
    <Container className="max-w-3xl">
      <div className="flex min-h-64 items-center justify-center">
        <LoadingIndicator label="Opening your vendor account…" />
      </div>
    </Container>
  );
}

export default function VendorEntryPage() {
  return (
    <RoleGuard role="vendor">
      <VendorEntryContent />
    </RoleGuard>
  );
}
