"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOrderSession } from "@/components/orders/order-session-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  getProfileUpdateErrorMessage,
  updateMyProfile,
} from "@/lib/api/auth";
import {
  getCurrentPathWithQuery,
  getLoginPath,
  getRoleHome,
} from "@/lib/auth/redirects";
import type { UserResponse } from "@/types/auth";

function CustomerProfileForm({
  isSessionActive,
  onSaved,
  user,
}: {
  isSessionActive: boolean;
  onSaved: (profile: UserResponse) => void;
  user: UserResponse;
}) {
  const [fullName, setFullName] = useState(user.full_name);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName || trimmedName.length > 150) {
      setErrorMessage("Enter a name between 1 and 150 characters.");
      setSuccessMessage(null);
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const updatedProfile = await updateMyProfile(isSessionActive, {
        full_name: trimmedName,
      });
      if (
        updatedProfile.id !== user.id ||
        updatedProfile.role !== user.role
      ) {
        throw new Error("The returned profile does not match this account.");
      }
      onSaved(updatedProfile);
      setFullName(updatedProfile.full_name);
      setSuccessMessage("Your profile has been updated.");
    } catch (error) {
      setErrorMessage(getProfileUpdateErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="mt-8 grid gap-5" noValidate onSubmit={handleSubmit}>
      <h2 className="text-xl font-semibold text-foreground">Profile details</h2>
      {errorMessage ? (
        <ErrorState title="Profile not updated" message={errorMessage} />
      ) : null}
      {successMessage ? (
        <p
          className="rounded-xl border border-emerald-700/20 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          role="status"
        >
          {successMessage}
        </p>
      ) : null}
      <Input
        autoComplete="name"
        id="account-full-name"
        label="Full name"
        maxLength={150}
        minLength={1}
        onChange={(event) => setFullName(event.target.value)}
        required
        value={fullName}
      />
      <Input
        autoComplete="email"
        id="account-email"
        label="Email"
        readOnly
        value={user.email}
      />
      <p className="-mt-3 text-xs leading-5 text-muted">
        Email address changes require a separate verification flow and are not
        available here.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button disabled={isSaving} type="submit">
          {isSaving ? "Saving…" : "Save profile"}
        </Button>
        <Button
          disabled={isSaving || fullName === user.full_name}
          onClick={() => {
            setFullName(user.full_name);
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
          type="button"
          variant="outline"
        >
          Discard changes
        </Button>
      </div>
    </form>
  );
}

export default function AccountPage() {
  const router = useRouter();
  const {
    sessionActive,
    sessionMessage,
    signOut,
    status,
    updateProfile,
    user,
  } = useAuth();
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
        <CustomerProfileForm
          isSessionActive={sessionActive}
          onSaved={updateProfile}
          user={user}
        />
      </Card>
    );
  }

  return (
      <main className="flex flex-1 items-center py-12 sm:py-16">
        <Container className="max-w-3xl">{content}</Container>
      </main>
  );
}
