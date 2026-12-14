import { ApiError, apiClient } from "@/lib/api/client";
import { VENDOR_ENDPOINTS } from "@/lib/api/endpoints";
import type {
  VendorProfileCreate,
  VendorProfileResponse,
  VendorProfileUpdate,
} from "@/types/vendor";

function requireVendorProfile(
  profile: VendorProfileResponse | undefined,
): VendorProfileResponse {
  if (!profile || typeof profile !== "object") {
    throw new Error("The vendor service did not return a profile.");
  }

  return profile;
}

export async function getMyVendorProfile(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<VendorProfileResponse> {
  return requireVendorProfile(
    await apiClient.get<VendorProfileResponse>(VENDOR_ENDPOINTS.myProfile, {
      sessionActive,
      signal,
    }),
  );
}

export async function createVendorProfile(
  sessionActive: boolean,
  profile: VendorProfileCreate,
): Promise<VendorProfileResponse> {
  return requireVendorProfile(
    await apiClient.post<VendorProfileResponse>(
      VENDOR_ENDPOINTS.profile,
      profile,
      { sessionActive },
    ),
  );
}

export async function updateVendorProfile(
  sessionActive: boolean,
  profile: VendorProfileUpdate,
): Promise<VendorProfileResponse> {
  return requireVendorProfile(
    await apiClient.put<VendorProfileResponse>(
      VENDOR_ENDPOINTS.myProfile,
      profile,
      { sessionActive },
    ),
  );
}

export function getVendorProfileApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your session has expired. Sign in again to continue.";
    }

    if (error.status === 403) {
      return "An active vendor account is required to manage this profile.";
    }

    if (error.status >= 500) {
      return "The vendor profile service is temporarily unavailable. Please try again.";
    }

    if (typeof error.detail === "string") {
      return error.detail;
    }

    return error.message;
  }

  if (
    error instanceof Error &&
    error.message.includes("NEXT_PUBLIC_API_BASE_URL")
  ) {
    return "The backend address is not configured. Configure the frontend API URL before making requests.";
  }

  if (error instanceof TypeError) {
    return "Could not reach the vendor profile service. Check your connection and try again.";
  }

  return error instanceof Error
    ? error.message
    : "Unable to load the vendor profile.";
}
