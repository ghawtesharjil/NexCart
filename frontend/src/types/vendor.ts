import type { UserResponse } from "@/types/auth";

export interface VendorProfileCreate {
  business_name: string;
  business_description?: string | null;
  contact_phone: string;
  business_address: string;
}

export interface VendorProfileUpdate {
  business_name?: string;
  business_description?: string | null;
  contact_phone?: string;
  business_address?: string;
}

export interface VendorProfileResponse extends VendorProfileCreate {
  id: number;
  user_id: number;
  created_at: string;
  updated_at: string;
}

export interface AdminVendorResponse
  extends Pick<
    UserResponse,
    "id" | "full_name" | "email" | "is_active" | "vendor_status" | "created_at"
  > {
  vendor_profile: VendorProfileResponse | null;
}
