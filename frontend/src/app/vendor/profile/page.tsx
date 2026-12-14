"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api/client";
import { RoleGuard } from "@/components/auth/role-guard";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  createVendorProfile,
  getMyVendorProfile,
  getVendorProfileApiErrorMessage,
  updateVendorProfile,
} from "@/lib/api/vendors";
import type {
  VendorProfileCreate,
  VendorProfileResponse,
} from "@/types/vendor";

type ProfileLoadState = {
  requestKey: string;
} & (
  | { status: "loading" }
  | { status: "loaded"; profile: VendorProfileResponse | null }
  | { status: "error"; message: string }
);

type ProfileField = "business_name" | "contact_phone" | "business_address";
type ProfileErrors = Partial<Record<ProfileField, string>>;

function VendorProfileContent() {
  const auth = useAuth();
  const [loadState, setLoadState] = useState<ProfileLoadState>({
    requestKey: "",
    status: "loading",
  });
  const [businessName, setBusinessName] = useState("");
  const [businessDescription, setBusinessDescription] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ProfileErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const requestKey = `${auth.user?.id ?? "anonymous"}:${reloadKey}`;
  const currentLoadState: ProfileLoadState =
    loadState.requestKey === requestKey
      ? loadState
      : { requestKey, status: "loading" };

  useEffect(() => {
    if (!auth.sessionActive || auth.status !== "authenticated") {
      return;
    }

    const controller = new AbortController();

    void getMyVendorProfile(auth.sessionActive, controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) {
          return;
        }

        setBusinessName(profile.business_name);
        setBusinessDescription(profile.business_description ?? "");
        setContactPhone(profile.contact_phone);
        setBusinessAddress(profile.business_address);
        setLoadState({ requestKey, status: "loaded", profile });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        if (error instanceof ApiError && error.status === 404) {
          setLoadState({ requestKey, status: "loaded", profile: null });
          return;
        }

        setLoadState({
          requestKey,
          status: "error",
          message: getVendorProfileApiErrorMessage(error),
        });
      });

    return () => controller.abort();
  }, [auth.sessionActive, auth.status, requestKey]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const name = businessName.trim();
    const phone = contactPhone.trim();
    const address = businessAddress.trim();
    const errors: ProfileErrors = {};

    if (name.length < 2 || name.length > 150) {
      errors.business_name = "Use between 2 and 150 characters.";
    }
    if (phone.length < 7 || phone.length > 20) {
      errors.contact_phone = "Use between 7 and 20 characters.";
    }
    if (address.length < 5) {
      errors.business_address = "Use at least 5 characters.";
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    if (!auth.sessionActive || !auth.user || auth.user.role !== "vendor") {
      setFormError("An authenticated vendor account is required.");
      return;
    }

    setIsSubmitting(true);
    const profileData: VendorProfileCreate = {
      business_name: name,
      business_description: businessDescription.trim() || null,
      contact_phone: phone,
      business_address: address,
    };

    try {
      const savedProfile =
        currentLoadState.status === "loaded" && currentLoadState.profile
          ? await updateVendorProfile(auth.sessionActive, profileData)
          : await createVendorProfile(auth.sessionActive, profileData);

      setLoadState({ requestKey, status: "loaded", profile: savedProfile });
      setSuccessMessage("Your vendor profile has been saved.");
    } catch (error) {
      setFormError(getVendorProfileApiErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  let formContent;
  if (currentLoadState.status === "loading") {
    formContent = (
      <Card className="p-7 sm:p-10">
        <LoadingIndicator label="Loading your vendor profile…" />
      </Card>
    );
  } else if (currentLoadState.status === "error") {
    formContent = (
      <div className="grid gap-5">
        <ErrorState title="Vendor profile could not be loaded" message={currentLoadState.message} />
        <Button
          className="justify-self-start"
          onClick={() => setReloadKey((key) => key + 1)}
          variant="outline"
        >
          Try again
        </Button>
      </div>
    );
  } else {
    formContent = (
      <Card className="p-6 sm:p-9">
        <form className="grid gap-5" noValidate onSubmit={handleSubmit}>
          {formError ? (
            <ErrorState title="Profile could not be saved" message={formError} />
          ) : null}
          {successMessage ? (
            <p role="status" className="rounded-xl bg-soft p-4 text-sm text-brand-dark">
              {successMessage}
            </p>
          ) : null}

          <Input
            autoComplete="organization"
            error={fieldErrors.business_name}
            id="vendor-business-name"
            label="Business name"
            maxLength={150}
            onChange={(event) => setBusinessName(event.target.value)}
            required
            value={businessName}
          />

          <div className="grid gap-2">
            <label
              htmlFor="vendor-business-description"
              className="text-sm font-medium text-foreground"
            >
              Business description <span className="text-muted">(optional)</span>
            </label>
            <textarea
              id="vendor-business-description"
              className="min-h-28 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
              onChange={(event) => setBusinessDescription(event.target.value)}
              value={businessDescription}
            />
          </div>

          <Input
            autoComplete="tel"
            error={fieldErrors.contact_phone}
            id="vendor-contact-phone"
            label="Contact phone"
            maxLength={20}
            onChange={(event) => setContactPhone(event.target.value)}
            required
            value={contactPhone}
          />

          <div className="grid gap-2">
            <label
              htmlFor="vendor-business-address"
              className="text-sm font-medium text-foreground"
            >
              Business address
            </label>
            <textarea
              id="vendor-business-address"
              aria-invalid={fieldErrors.business_address ? true : undefined}
              aria-describedby={
                fieldErrors.business_address
                  ? "vendor-business-address-error"
                  : undefined
              }
              className={`min-h-24 w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10 ${
                fieldErrors.business_address ? "border-red-500" : "border-border"
              }`}
              onChange={(event) => setBusinessAddress(event.target.value)}
              required
              value={businessAddress}
            />
            {fieldErrors.business_address ? (
              <p
                id="vendor-business-address-error"
                className="text-sm text-red-700"
              >
                {fieldErrors.business_address}
              </p>
            ) : null}
          </div>

          <Button disabled={isSubmitting} type="submit">
            {isSubmitting
              ? "Saving profile…"
              : currentLoadState.profile
                ? "Save profile changes"
                : "Create vendor profile"}
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <Container className="max-w-3xl">
      <div className="mb-7">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
          Vendor profile
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {currentLoadState.status === "loaded" && currentLoadState.profile
            ? "Your business information"
            : "Complete your business profile"}
        </h1>
        <p className="mt-3 leading-7 text-muted">
          This profile is required for vendor approval. You can update your
          information while your application is pending or rejected.
        </p>
      </div>
      {formContent}
    </Container>
  );
}

export default function VendorProfilePage() {
  return (
    <RoleGuard role="vendor">
      <VendorProfileContent />
    </RoleGuard>
  );
}
