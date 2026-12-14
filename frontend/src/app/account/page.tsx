"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOrderSession } from "@/components/orders/order-session-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  getCurrentPathWithQuery,
  getLoginPath,
  getRoleHome,
} from "@/lib/auth/redirects";

export default function AccountPage() {
  const router = useRouter();
  const { sessionMessage, signOut, status, user } = useAuth();
  const { clearRecentOrder } = useOrderSession();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(getLoginPath(getCurrentPathWithQuery()));
    } else if (
      status === "authenticated" &&
      user &&
      user.role !== "customer"
    ) {
      router.replace(getRoleHome(user.role));
    }
  }, [router, status, user]);

  function handleSignOut() {
    clearRecentOrder();
    signOut();
    router.replace("/");
  }

  let content;
  if (status === "loading") {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Restoring your customer session…" />
      </Card>
    );
  } else if (status === "error") {
    content = (
      <div className="grid gap-5">
        <ErrorState
          title="Account could not be verified"
          message={
            sessionMessage ??
            "We couldn't verify your session. Check your connection and try again."
          }
        />
        <Link
          href={getLoginPath("/account")}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          Go to login
        </Link>
      </div>
    );
  } else if (
    status === "unauthenticated" ||
    !user ||
    user.role !== "customer"
  ) {
    content = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Taking you to login…" />
      </Card>
    );
  } else {
    content = (
      <Card className="p-7 sm:p-10">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Customer account
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Hello, {user.full_name}
            </h1>
            <p className="mt-3 leading-7 text-muted">
              Your profile information from Sarvify.
            </p>
          </div>
          <Button onClick={handleSignOut} variant="outline">
            Log out
          </Button>
        </div>

        <dl className="mt-8 divide-y divide-border rounded-2xl border border-border">
          <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
            <dt className="text-sm font-medium text-muted">Full name</dt>
            <dd className="break-words text-sm font-medium text-foreground">
              {user.full_name}
            </dd>
          </div>
          <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
            <dt className="text-sm font-medium text-muted">Email</dt>
            <dd className="break-words text-sm font-medium text-foreground">
              {user.email}
            </dd>
          </div>
          <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
            <dt className="text-sm font-medium text-muted">Account type</dt>
            <dd className="text-sm font-medium capitalize text-foreground">
              {user.role}
            </dd>
          </div>
          <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
            <dt className="text-sm font-medium text-muted">Account status</dt>
            <dd className="text-sm font-medium text-foreground">
              {user.is_active ? "Active" : "Inactive"}
            </dd>
          </div>
        </dl>
      </Card>
    );
  }

  return (
      <main className="flex flex-1 items-center py-12 sm:py-16">
        <Container className="max-w-3xl">{content}</Container>
      </main>
  );
}
