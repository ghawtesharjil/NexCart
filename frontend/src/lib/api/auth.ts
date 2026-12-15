import { ApiError, apiClient } from "@/lib/api/client";
import { AUTH_ENDPOINTS } from "@/lib/api/endpoints";
import type { UserProfileUpdate, UserResponse } from "@/types/auth";

export async function updateMyProfile(
  sessionActive: boolean,
  profile: UserProfileUpdate,
): Promise<UserResponse> {
  const updatedProfile = await apiClient.patch<UserResponse>(
    AUTH_ENDPOINTS.me,
    profile,
    { sessionActive },
  );
  if (!updatedProfile || typeof updatedProfile !== "object") {
    throw new Error("The authentication service did not return a profile.");
  }
  return updatedProfile;
}

export function getProfileUpdateErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Your session has expired. Sign in again to update your profile.";
    }
    if (error.status === 403) {
      return "Only an active customer account can update this profile.";
    }
    if (error.status === 422) {
      return "Enter a name between 1 and 150 characters.";
    }
    if (error.status >= 500) {
      return "Your profile could not be updated right now. Please try again.";
    }
    if (typeof error.detail === "string") {
      return error.detail;
    }
    return error.message;
  }

  if (error instanceof TypeError) {
    return "Could not reach the profile service. Check your connection and try again.";
  }

  return error instanceof Error
    ? error.message
    : "Your profile could not be updated. Please try again.";
}
