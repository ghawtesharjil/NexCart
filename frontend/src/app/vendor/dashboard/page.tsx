"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RoleGuard } from "@/components/auth/role-guard";
import { useAuth } from "@/components/auth/auth-provider";
import { VendorDashboardWorkspace } from "@/components/vendor/vendor-dashboard-workspace";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import { getOrderApiErrorMessage, getVendorOrders } from "@/lib/api/orders";
import {
  getMyProducts,
  getProductApiErrorMessage,
} from "@/lib/api/products";
import {
  getMyVendorProfile,
  getVendorProfileApiErrorMessage,
} from "@/lib/api/vendors";
import type { ProductResponse } from "@/types/product";
import type { VendorOrderResponse } from "@/types/order";

type DashboardState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      products: ProductResponse[];
      orders: VendorOrderResponse[];
    };

function ApprovedVendorDashboard() {
  const auth = useAuth();
  const router = useRouter();
  const [reloadKey, setReloadKey] = useState(0);
  const [dashboard, setDashboard] = useState<DashboardState>({
    status: "loading",
  });

  useEffect(() => {
    if (auth.status !== "authenticated" || !auth.sessionActive) {
      return;
    }

    const controller = new AbortController();
    void Promise.allSettled([
      getMyVendorProfile(auth.sessionActive, controller.signal),
      getMyProducts(auth.sessionActive, controller.signal),
      getVendorOrders(auth.sessionActive, controller.signal),
    ]).then(([profileResult, productsResult, ordersResult]) => {
      if (controller.signal.aborted) {
        return;
      }

      if (profileResult.status === "rejected") {
        if (
          profileResult.reason instanceof ApiError &&
          profileResult.reason.status === 404
        ) {
          router.replace("/vendor/profile?setup=1");
          return;
        }
        setDashboard({
          status: "error",
          message: getVendorProfileApiErrorMessage(profileResult.reason),
        });
        return;
      }

      if (productsResult.status === "rejected") {
        setDashboard({
          status: "error",
          message: getProductApiErrorMessage(productsResult.reason),
        });
        return;
      }

      if (ordersResult.status === "rejected") {
        setDashboard({
          status: "error",
          message: getOrderApiErrorMessage(ordersResult.reason),
        });
        return;
      }

      setDashboard({
        status: "ready",
        products: productsResult.value,
        orders: ordersResult.value,
      });
    });

    return () => controller.abort();
  }, [auth.sessionActive, auth.status, reloadKey, router]);

  return (
    <Container className="max-w-7xl">
      {dashboard.status === "loading" ? (
        <Card className="p-7 sm:p-10">
          <LoadingIndicator label="Loading your store performance…" />
        </Card>
      ) : dashboard.status === "error" ? (
        <div className="grid gap-5">
          <ErrorState
            title="Vendor dashboard unavailable"
            message={dashboard.message}
          />
          <Button
            className="justify-self-start"
            onClick={() => {
              setDashboard({ status: "loading" });
              setReloadKey((key) => key + 1);
            }}
            variant="outline"
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className="space-y-8">
          <Card className="flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                Approved vendor
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                Store dashboard
              </h1>
              <p className="mt-3 leading-7 text-muted">
                Review inventory, verified sales, and order fulfillment across
                your store. Performance figures are based only on your own
                products and orders.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/vendor/products"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                Manage products
              </Link>
              <Link
                href="/vendor/profile"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                Vendor profile
              </Link>
            </div>
          </Card>

          <VendorDashboardWorkspace
            products={dashboard.products}
            orders={dashboard.orders}
          />
        </div>
      )}
    </Container>
  );
}

export default function VendorDashboardPage() {
  return (
    <RoleGuard role="vendor" requireApprovedVendor>
      <ApprovedVendorDashboard />
    </RoleGuard>
  );
}
