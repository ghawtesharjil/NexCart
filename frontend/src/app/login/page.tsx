"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { apiClient } from "@/lib/api/client";
import { AUTH_ENDPOINTS } from "@/lib/api/endpoints";
import { getAuthErrorMessage } from "@/lib/auth/messages";
import {
  getPostLoginPath,
  getRegistrationPath,
  getSafeRelativePath,
} from "@/lib/auth/redirects";
import type { UserLogin, UserResponse } from "@/types/auth";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { sessionMessage, signIn, status, user } = useAuth();
  const returnTo = getSafeRelativePath(searchParams?.get("returnTo") ?? null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionInFlight = useRef(false);

  useEffect(() => {
    if (status === "authenticated" && user) {
      router.replace(getPostLoginPath(user.role, returnTo));
    }
  }, [returnTo, router, status, user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current) {
      return;
    }

    const trimmedEmail = email.trim();
    const nextEmailError = !trimmedEmail
      ? "Enter your email address."
      : !EMAIL_PATTERN.test(trimmedEmail)
        ? "Enter a valid email address."
        : undefined;
    const nextPasswordError = password ? undefined : "Enter your password.";

    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setFormError(null);
    if (nextEmailError || nextPasswordError) {
      return;
    }

    submissionInFlight.current = true;
    setIsSubmitting(true);

    const requestBody: UserLogin = {
      email: trimmedEmail,
      password,
    };

    try {
      await apiClient.post<UserResponse>(
        AUTH_ENDPOINTS.login,
        requestBody,
      );

      const signedInUser = await signIn();
      router.replace(getPostLoginPath(signedInUser.role, returnTo));
    } catch (error) {
      setFormError(
        getAuthErrorMessage(
          error,
          "We couldn't sign you in. Please try again.",
        ),
      );
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  if (status === "loading" || status === "authenticated") {
    return (
      <AuthPageShell
        eyebrow="Account sign in"
        title="Welcome back."
        description="Checking your account session."
      >
        <LoadingIndicator label="Restoring your session…" />
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      eyebrow="Account sign in"
      title="Welcome back."
      description="Sign in to continue to your Sarvify account."
    >
      <form className="grid gap-5" noValidate onSubmit={handleSubmit}>
        {sessionMessage && (
          <ErrorState title="Session notice" message={sessionMessage} />
        )}
        {formError && <ErrorState title="Login unsuccessful" message={formError} />}

        <Input
          autoComplete="email"
          error={emailError}
          id="login-email"
          label="Email"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
        <div className="relative">
          <Input
            autoComplete="current-password"
            className="pr-20"
            error={passwordError}
            id="login-password"
            label="Password"
            onChange={(event) => setPassword(event.target.value)}
            required
            type={passwordVisible ? "text" : "password"}
            value={password}
          />
          <button
            aria-label={passwordVisible ? "Hide password" : "Show password"}
            aria-pressed={passwordVisible}
            className="absolute right-3 top-8 rounded-md px-2 py-1 text-xs font-semibold text-brand hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            onClick={() => setPasswordVisible((visible) => !visible)}
            type="button"
          >
            {passwordVisible ? "Hide" : "Show"}
          </button>
        </div>

        <Button className="w-full" disabled={isSubmitting} type="submit">
          {isSubmitting ? "Signing in…" : "Login"}
        </Button>

        <p className="text-center text-sm text-muted">
          New to Sarvify?{" "}
          <Link
            href={getRegistrationPath(returnTo)}
            className="font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Create a customer account
          </Link>
        </p>
      </form>
    </AuthPageShell>
  );
}
