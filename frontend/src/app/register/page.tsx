"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api/client";
import { AUTH_ENDPOINTS } from "@/lib/api/endpoints";
import {
  getLoginPath,
  getSafeRelativePath,
} from "@/lib/auth/redirects";
import { getAuthErrorMessage } from "@/lib/auth/messages";
import type {
  RegistrationRole,
  UserRegister,
  UserResponse,
} from "@/types/auth";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type RegistrationField = "full_name" | "email" | "password" | "confirmPassword";
type RegistrationErrors = Partial<Record<RegistrationField, string>>;

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState<RegistrationRole>("customer");
  const searchParams = useSearchParams();
  const returnTo = getSafeRelativePath(searchParams?.get("returnTo") ?? null);
  const [fieldErrors, setFieldErrors] = useState<RegistrationErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [registeredRole, setRegisteredRole] =
    useState<RegistrationRole | null>(null);
  const submissionInFlight = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current) {
      return;
    }

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const errors: RegistrationErrors = {};

    if (!trimmedName) {
      errors.full_name = "Enter your name.";
    } else if (trimmedName.length > 150) {
      errors.full_name = "Your name must be 150 characters or fewer.";
    }
    if (!trimmedEmail) {
      errors.email = "Enter your email address.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = "Enter a valid email address.";
    }
    if (!password) {
      errors.password = "Enter a password.";
    } else if (password.length < 8) {
      errors.password = "Use at least 8 characters.";
    }
    if (!confirmPassword) {
      errors.confirmPassword = "Confirm your password.";
    } else if (password !== confirmPassword) {
      errors.confirmPassword = "The passwords do not match.";
    }

    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    submissionInFlight.current = true;
    setIsSubmitting(true);

    const requestBody: UserRegister = {
      full_name: trimmedName,
      email: trimmedEmail,
      password,
      role,
    };

    try {
      const response = await apiClient.post<UserResponse>(
        AUTH_ENDPOINTS.register,
        requestBody,
      );

      if (!response || response.role !== role) {
        throw new Error(
          "The backend did not confirm the selected account registration. Please try again.",
        );
      }

      if (role === "vendor" && response.vendor_status !== "pending") {
        throw new Error(
          "The backend did not confirm that your vendor application is pending.",
        );
      }

      setRegisteredRole(role);
      setPassword("");
      setConfirmPassword("");
    } catch (error) {
      setFormError(
        getAuthErrorMessage(
          error,
          "We couldn't complete registration. Please try again.",
        ),
      );
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  if (registeredRole) {
    const isVendor = registeredRole === "vendor";
    return (
      <AuthPageShell
        eyebrow={isVendor ? "Vendor application received" : "Registration complete"}
        title={
          isVendor
            ? "Your vendor account is pending approval."
            : "Your customer account is ready."
        }
        description={
          isVendor
            ? "Sign in to complete your vendor profile while the admin review is pending."
            : "Registration does not sign you in automatically. Sign in to continue."
        }
      >
        <div className="rounded-2xl border border-brand/20 bg-brand-soft p-5">
          <p className="font-medium text-brand-dark">
            {isVendor
              ? "Your vendor account was created and is awaiting admin approval."
              : "Your customer account was created successfully."}
          </p>
        </div>
        <Link
          href={getLoginPath(returnTo)}
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Continue to login
        </Link>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      eyebrow="Create an account"
      title="Join Sarvify."
      description="Choose a customer or vendor account type to get started."
    >
      <form className="grid gap-5" noValidate onSubmit={handleSubmit}>
        {formError && <ErrorState title="Registration unsuccessful" message={formError} />}

        <fieldset className="grid gap-3">
          <legend className="text-sm font-medium text-foreground">
            Account type
          </legend>
          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-foreground">
            <input
              checked={role === "customer"}
              disabled={isSubmitting}
              name="registration-role"
              onChange={() => setRole("customer")}
              type="radio"
              value="customer"
            />
            Customer
          </label>
          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-foreground">
            <input
              checked={role === "vendor"}
              disabled={isSubmitting}
              name="registration-role"
              onChange={() => setRole("vendor")}
              type="radio"
              value="vendor"
            />
            Vendor
          </label>
        </fieldset>

        <Input
          autoComplete="name"
          error={fieldErrors.full_name}
          id="register-full-name"
          label="Full name"
          maxLength={150}
          minLength={1}
          onChange={(event) => setFullName(event.target.value)}
          required
          value={fullName}
        />
        <Input
          autoComplete="email"
          error={fieldErrors.email}
          id="register-email"
          label="Email"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
        <Input
          autoComplete="new-password"
          error={fieldErrors.password}
          id="register-password"
          label="Password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        <Input
          autoComplete="new-password"
          error={fieldErrors.confirmPassword}
          id="register-confirm-password"
          label="Confirm password"
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
          type="password"
          value={confirmPassword}
        />
        <p className="-mt-2 text-xs leading-5 text-muted">
          Passwords must contain at least 8 characters.
        </p>

        <p className="text-xs leading-5 text-muted">
          By continuing, you agree to our{" "}
          <Link
            className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
            href="/terms"
          >
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link
            className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
            href="/privacy"
          >
            Privacy Policy
          </Link>
          . Review our{" "}
          <Link
            className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
            href="/shipping"
          >
            Shipping &amp; Delivery
          </Link>{" "}
          and{" "}
          <Link
            className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
            href="/returns-policy"
          >
            Returns, Refunds &amp; Payments
          </Link>
          .
        </p>

        <Button className="w-full" disabled={isSubmitting} type="submit">
          {isSubmitting
            ? "Creating account…"
            : role === "vendor"
              ? "Create vendor account"
              : "Create customer account"}
        </Button>

        <p className="text-center text-sm text-muted">
          Already have an account?{" "}
          <Link
            href={getLoginPath(returnTo)}
            className="font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Login
          </Link>
        </p>
      </form>
    </AuthPageShell>
  );
}
