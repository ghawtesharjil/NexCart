import { apiClient } from "@/lib/api/client";
import { COUPON_ENDPOINTS } from "@/lib/api/endpoints";
import type {
  Coupon,
  CouponInput,
  CouponValidation,
} from "@/types/phase6";

function requireCoupon(value: Coupon | undefined): Coupon {
  if (!value || typeof value !== "object") {
    throw new Error("The coupon service did not return coupon details.");
  }
  return value;
}

export async function validateCoupon(
  accessToken: string,
  code: string,
): Promise<CouponValidation> {
  const result = await apiClient.post<CouponValidation>(
    COUPON_ENDPOINTS.validate,
    { code },
    { accessToken },
  );
  if (!result || typeof result !== "object") {
    throw new Error("The coupon service did not return validation details.");
  }
  return result;
}

export async function getAdminCoupons(
  accessToken: string,
  signal?: AbortSignal,
): Promise<Coupon[]> {
  const coupons = await apiClient.get<Coupon[]>(
    COUPON_ENDPOINTS.admin,
    { accessToken, signal },
  );
  if (!Array.isArray(coupons)) {
    throw new Error("The coupon service did not return a coupon list.");
  }
  return coupons;
}

export async function createAdminCoupon(
  accessToken: string,
  coupon: CouponInput,
): Promise<Coupon> {
  return requireCoupon(
    await apiClient.post<Coupon>(
      COUPON_ENDPOINTS.admin,
      coupon,
      { accessToken },
    ),
  );
}

export async function updateAdminCoupon(
  accessToken: string,
  couponId: number,
  coupon: CouponInput,
): Promise<Coupon> {
  return requireCoupon(
    await apiClient.put<Coupon>(
      COUPON_ENDPOINTS.byId(couponId),
      coupon,
      { accessToken },
    ),
  );
}

export async function setAdminCouponActive(
  accessToken: string,
  couponId: number,
  isActive: boolean,
): Promise<Coupon> {
  return requireCoupon(
    await apiClient.patch<Coupon>(
      COUPON_ENDPOINTS.active(couponId),
      { is_active: isActive },
      { accessToken },
    ),
  );
}
