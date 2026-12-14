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
  sessionActive: boolean,
  code: string,
): Promise<CouponValidation> {
  const result = await apiClient.post<CouponValidation>(
    COUPON_ENDPOINTS.validate,
    { code },
    { sessionActive },
  );
  if (!result || typeof result !== "object") {
    throw new Error("The coupon service did not return validation details.");
  }
  return result;
}

export async function getAdminCoupons(
  sessionActive: boolean,
  signal?: AbortSignal,
): Promise<Coupon[]> {
  const coupons = await apiClient.get<Coupon[]>(
    COUPON_ENDPOINTS.admin,
    { sessionActive, signal },
  );
  if (!Array.isArray(coupons)) {
    throw new Error("The coupon service did not return a coupon list.");
  }
  return coupons;
}

export async function createAdminCoupon(
  sessionActive: boolean,
  coupon: CouponInput,
): Promise<Coupon> {
  return requireCoupon(
    await apiClient.post<Coupon>(
      COUPON_ENDPOINTS.admin,
      coupon,
      { sessionActive },
    ),
  );
}

export async function updateAdminCoupon(
  sessionActive: boolean,
  couponId: number,
  coupon: CouponInput,
): Promise<Coupon> {
  return requireCoupon(
    await apiClient.put<Coupon>(
      COUPON_ENDPOINTS.byId(couponId),
      coupon,
      { sessionActive },
    ),
  );
}

export async function setAdminCouponActive(
  sessionActive: boolean,
  couponId: number,
  isActive: boolean,
): Promise<Coupon> {
  return requireCoupon(
    await apiClient.patch<Coupon>(
      COUPON_ENDPOINTS.active(couponId),
      { is_active: isActive },
      { sessionActive },
    ),
  );
}
