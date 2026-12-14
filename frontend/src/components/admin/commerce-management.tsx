"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import {
  createAdminCoupon,
  getAdminCoupons,
  setAdminCouponActive,
  updateAdminCoupon,
} from "@/lib/api/coupons";
import {
  decideAdminReturnRequest,
  getAdminReturnRequests,
  refreshAdminReturnRefund,
} from "@/lib/api/returns";
import { formatOrderDate } from "@/components/orders/order-summary";
import { formatCartAmount } from "@/lib/format-cart-amount";
import type { Coupon, CouponInput, ReturnRequest } from "@/types/phase6";

interface CouponDraft {
  code: string;
  discountType: CouponInput["discount_type"];
  discountValue: string;
  minimumSubtotal: string;
  startsAt: string;
  expiresAt: string;
  maxRedemptions: string;
  perCustomerLimit: string;
}

const initialDraft: CouponDraft = {
  code: "",
  discountType: "percentage",
  discountValue: "",
  minimumSubtotal: "0",
  startsAt: "",
  expiresAt: "",
  maxRedemptions: "",
  perCustomerLimit: "1",
};

function getLocalDateTime(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  const offset = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offset).toISOString().slice(0, 16);
}

function toInput(coupon: Coupon): CouponDraft {
  return {
    code: coupon.code,
    discountType: coupon.discount_type,
    discountValue: coupon.discount_value,
    minimumSubtotal: coupon.minimum_subtotal,
    startsAt: getLocalDateTime(coupon.starts_at),
    expiresAt: coupon.expires_at ? getLocalDateTime(coupon.expires_at) : "",
    maxRedemptions:
      coupon.max_redemptions === null ? "" : String(coupon.max_redemptions),
    perCustomerLimit: String(coupon.per_customer_limit),
  };
}

function buildCouponInput(
  draft: CouponDraft,
  isActive: boolean,
): CouponInput {
  const startsAt = new Date(draft.startsAt);
  if (!draft.startsAt || Number.isNaN(startsAt.getTime())) {
    throw new Error("Choose a valid coupon start date and time.");
  }
  const expiresAt = draft.expiresAt ? new Date(draft.expiresAt) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) {
    throw new Error("Choose a valid coupon expiry date and time.");
  }
  return {
    code: draft.code.trim().toUpperCase(),
    discount_type: draft.discountType,
    discount_value: draft.discountValue,
    minimum_subtotal: draft.minimumSubtotal,
    starts_at: startsAt.toISOString(),
    expires_at: expiresAt ? expiresAt.toISOString() : null,
    max_redemptions: draft.maxRedemptions
      ? Number(draft.maxRedemptions)
      : null,
    per_customer_limit: Number(draft.perCustomerLimit),
    is_active: isActive,
  };
}

function errorText(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") {
    return error.detail;
  }
  if (error instanceof TypeError) {
    return "Could not reach the admin service. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

export function CommerceManagement() {
  const { sessionActive, signOut, user } = useAuth();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [resource, setResource] = useState<{
    requestKey: string;
    status: "loading" | "ready" | "error";
    error: string | null;
  }>({ requestKey: "", status: "loading", error: null });
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [couponDraft, setCouponDraft] = useState<CouponDraft>(initialDraft);
  const [editingCouponId, setEditingCouponId] = useState<number | null>(null);
  const [couponAction, setCouponAction] = useState<string | null>(null);
  const [returnActionId, setReturnActionId] = useState<number | null>(null);
  const [rejectionDrafts, setRejectionDrafts] = useState<
    Record<number, string>
  >({});
  const [reloadVersion, setReloadVersion] = useState(0);
  const adminId = user?.role === "admin" ? user.id : null;
  const requestKey = `${adminId ?? "no-admin"}:${reloadVersion}`;
  const status =
    resource.requestKey === requestKey ? resource.status : "loading";
  const loadError =
    resource.requestKey === requestKey ? resource.error : null;

  const refresh = useCallback(() => {
    setReloadVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (!sessionActive || adminId === null) {
      return;
    }

    const controller = new AbortController();
    let active = true;
    void Promise.all([
      getAdminCoupons(sessionActive, controller.signal),
      getAdminReturnRequests(sessionActive, controller.signal),
    ])
      .then(([couponList, returnList]) => {
        if (active) {
          setCoupons(couponList);
          setReturns(returnList);
          setResource({ requestKey, status: "ready", error: null });
        }
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          signOut();
          return;
        }
        setResource({
          requestKey,
          status: "error",
          error: errorText(cause),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionActive, adminId, reloadVersion, requestKey, signOut]);

  async function submitCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionActive) {
      setActionError("An administrator session is required.");
      return;
    }
    setCouponAction("save");
    setActionError(null);
    setNotice(null);
    try {
      const input = buildCouponInput(
        couponDraft,
        editingCouponId
          ? coupons.find((coupon) => coupon.id === editingCouponId)?.is_active ??
              true
          : true,
      );
      if (input.discount_type === "percentage" && Number(input.discount_value) > 100) {
        throw new Error("Percentage discounts cannot exceed 100.");
      }
      const updated = editingCouponId
        ? await updateAdminCoupon(sessionActive, editingCouponId, input)
        : await createAdminCoupon(sessionActive, input);
      setCoupons((current) =>
        editingCouponId
          ? current.map((coupon) =>
              coupon.id === updated.id ? updated : coupon,
            )
          : [updated, ...current],
      );
      setNotice(
        editingCouponId
          ? `Coupon ${updated.code} updated.`
          : `Coupon ${updated.code} created.`,
      );
      setCouponDraft(initialDraft);
      setEditingCouponId(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(errorText(cause));
      }
    } finally {
      setCouponAction(null);
    }
  }

  async function toggleCoupon(coupon: Coupon) {
    if (!sessionActive) {
      return;
    }
    setCouponAction(`coupon-${coupon.id}`);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await setAdminCouponActive(
        sessionActive,
        coupon.id,
        !coupon.is_active,
      );
      setCoupons((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice(
        `${updated.code} ${updated.is_active ? "activated" : "deactivated"}.`,
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(errorText(cause));
      }
    } finally {
      setCouponAction(null);
    }
  }

  async function decideReturn(
    request: ReturnRequest,
    decision: "approve" | "reject",
  ) {
    if (!sessionActive) {
      return;
    }
    const rejectionReason = rejectionDrafts[request.id]?.trim();
    if (decision === "reject" && (!rejectionReason || rejectionReason.length < 5)) {
      setActionError("Enter a rejection reason of at least five characters.");
      return;
    }
    setReturnActionId(request.id);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await decideAdminReturnRequest(
        sessionActive,
        request.id,
        decision,
        rejectionReason,
      );
      setReturns((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice(
        decision === "approve"
          ? `Return request #${request.id} approved. Refund status: ${statusLabel(updated.status)}.`
          : `Return request #${request.id} rejected.`,
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(errorText(cause));
      }
    } finally {
      setReturnActionId(null);
    }
  }

  async function refreshRefund(request: ReturnRequest) {
    if (!sessionActive) {
      return;
    }
    setReturnActionId(request.id);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await refreshAdminReturnRefund(
        sessionActive,
        request.id,
      );
      setReturns((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice(`Refund status for order #${request.order_id}: ${statusLabel(updated.status)}.`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(errorText(cause));
      }
    } finally {
      setReturnActionId(null);
    }
  }

  if (status === "loading") {
    return <LoadingIndicator label="Loading coupons and return requests..." />;
  }
  if (status === "error") {
    return (
      <div className="grid gap-4">
        <ErrorState
          title="Commerce management could not be loaded"
          message={loadError ?? "Try again in a moment."}
        />
        <Button className="justify-self-start" onClick={refresh} variant="outline">
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-8">
      <div className="flex justify-end">
        <Button onClick={refresh} variant="outline">
          Refresh coupons and returns
        </Button>
      </div>
      {actionError ? (
        <ErrorState title="Action could not be completed" message={actionError} />
      ) : null}
      {notice ? (
        <p
          className="rounded-xl border border-brand/20 bg-soft px-4 py-3 text-sm text-foreground"
          role="status"
        >
          {notice}
        </p>
      ) : null}

      <section aria-labelledby="admin-coupons-heading" className="grid gap-5">
        <div>
          <h2
            className="text-xl font-semibold text-foreground"
            id="admin-coupons-heading"
          >
            Coupons and offers
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Manage percentage or fixed-amount coupons. Coupon rules and
            redemptions are enforced by the backend at checkout.
          </p>
        </div>
        <Card className="grid gap-5 p-5 sm:p-7">
          <h3 className="font-semibold text-foreground">
            {editingCouponId ? "Edit coupon" : "Create coupon"}
          </h3>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => void submitCoupon(event)}>
            <Input
              autoCapitalize="characters"
              label="Coupon code"
              maxLength={32}
              minLength={3}
              onChange={(event) =>
                setCouponDraft((draft) => ({ ...draft, code: event.target.value }))
              }
              pattern="[A-Za-z0-9][A-Za-z0-9_-]{2,31}"
              required
              value={couponDraft.code}
            />
            <label className="grid gap-2 text-sm font-medium text-foreground">
              Discount type
              <select
                className="min-h-11 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                onChange={(event) => {
                  const discountType =
                    event.target.value === "fixed" ? "fixed" : "percentage";
                  setCouponDraft((draft) => ({ ...draft, discountType }));
                }}
                value={couponDraft.discountType}
              >
                <option value="percentage">Percentage</option>
                <option value="fixed">Fixed amount (INR)</option>
              </select>
            </label>
            <Input
              label={
                couponDraft.discountType === "percentage"
                  ? "Discount percentage"
                  : "Discount amount (INR)"
              }
              max={couponDraft.discountType === "percentage" ? 100 : undefined}
              min="0.01"
              onChange={(event) =>
                setCouponDraft((draft) => ({
                  ...draft,
                  discountValue: event.target.value,
                }))
              }
              required
              step="0.01"
              type="number"
              value={couponDraft.discountValue}
            />
            <Input
              label="Minimum order subtotal (INR)"
              min="0"
              onChange={(event) =>
                setCouponDraft((draft) => ({
                  ...draft,
                  minimumSubtotal: event.target.value,
                }))
              }
              required
              step="0.01"
              type="number"
              value={couponDraft.minimumSubtotal}
            />
            <Input
              label="Starts at"
              onChange={(event) =>
                setCouponDraft((draft) => ({
                  ...draft,
                  startsAt: event.target.value,
                }))
              }
              required
              type="datetime-local"
              value={couponDraft.startsAt}
            />
            <Input
              label="Expires at (optional)"
              onChange={(event) =>
                setCouponDraft((draft) => ({
                  ...draft,
                  expiresAt: event.target.value,
                }))
              }
              type="datetime-local"
              value={couponDraft.expiresAt}
            />
            <Input
              label="Maximum total redemptions (optional)"
              min="1"
              onChange={(event) =>
                setCouponDraft((draft) => ({
                  ...draft,
                  maxRedemptions: event.target.value,
                }))
              }
              type="number"
              value={couponDraft.maxRedemptions}
            />
            <Input
              label="Redemptions per customer"
              min="1"
              onChange={(event) =>
                setCouponDraft((draft) => ({
                  ...draft,
                  perCustomerLimit: event.target.value,
                }))
              }
              required
              type="number"
              value={couponDraft.perCustomerLimit}
            />
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <Button disabled={couponAction !== null} type="submit">
                {couponAction === "save"
                  ? "Saving..."
                  : editingCouponId
                    ? "Save coupon"
                    : "Create coupon"}
              </Button>
              {editingCouponId ? (
                <Button
                  onClick={() => {
                    setCouponDraft(initialDraft);
                    setEditingCouponId(null);
                  }}
                  type="button"
                  variant="outline"
                >
                  Cancel edit
                </Button>
              ) : null}
            </div>
          </form>
        </Card>
        {coupons.length === 0 ? (
          <p className="text-sm text-muted">No coupons have been created.</p>
        ) : (
          <ul className="grid gap-3">
            {coupons.map((coupon) => (
              <li key={coupon.id}>
                <Card className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-foreground">
                        {coupon.code}
                      </h3>
                      <span className="rounded-full bg-soft px-3 py-1 text-xs font-semibold capitalize text-muted">
                        {coupon.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-muted">
                      {coupon.discount_type === "percentage"
                        ? `${coupon.discount_value}% off`
                        : `${formatCartAmount(coupon.discount_value)} off`}
                      {" · "}Minimum {formatCartAmount(coupon.minimum_subtotal)}
                      {" · "}Redeemed {coupon.redemption_count}
                      {" · "}{coupon.reservation_count} reserved
                      {coupon.max_redemptions !== null
                        ? ` / ${coupon.max_redemptions}`
                        : ""}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Starts {formatOrderDate(coupon.starts_at)}
                      {coupon.expires_at
                        ? ` · Expires ${formatOrderDate(coupon.expires_at)}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="min-h-9 px-3 py-2 text-xs"
                      disabled={couponAction !== null}
                      onClick={() => {
                        setCouponDraft(toInput(coupon));
                        setEditingCouponId(coupon.id);
                        setActionError(null);
                      }}
                      variant="outline"
                    >
                      Edit
                    </Button>
                    <Button
                      className="min-h-9 px-3 py-2 text-xs"
                      disabled={couponAction !== null}
                      onClick={() => void toggleCoupon(coupon)}
                      variant="outline"
                    >
                      {couponAction === `coupon-${coupon.id}`
                        ? "Updating..."
                        : coupon.is_active
                          ? "Deactivate"
                          : "Activate"}
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-returns-heading" className="grid gap-5">
        <div>
          <h2
            className="text-xl font-semibold text-foreground"
            id="admin-returns-heading"
          >
            Return and refund requests
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Review customer requests. Approval initiates the existing full-order
            refund flow through Razorpay.
          </p>
        </div>
        {returns.length === 0 ? (
          <Card className="p-5">
            <p className="text-sm text-muted">No customer return requests.</p>
          </Card>
        ) : (
          <ul className="grid gap-4">
            {returns.map((request) => (
              <li key={request.id}>
                <Card className="grid gap-4 p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-foreground">
                        Return request #{request.id} · Order #{request.order_id}
                      </h3>
                      <p className="mt-1 text-xs text-muted">
                        Submitted {formatOrderDate(request.created_at)}
                      </p>
                    </div>
                    <span className="rounded-full bg-soft px-3 py-1 text-xs font-semibold capitalize text-foreground">
                      {statusLabel(request.status)}
                    </span>
                  </div>
                  <div>
                    <p className="font-medium text-foreground">
                      {request.reason}
                    </p>
                    <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-muted">
                      {request.details}
                    </p>
                    {request.rejection_reason ? (
                      <p className="mt-2 text-sm text-muted">
                        Rejection reason: {request.rejection_reason}
                      </p>
                    ) : null}
                    {request.payment_refund ? (
                      <p className="mt-2 text-sm text-muted">
                        Refund status: {request.payment_refund.status}
                        {request.payment_refund.processed_at
                          ? ` · Processed ${formatOrderDate(request.payment_refund.processed_at)}`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                  {request.status === "pending" ? (
                    <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                      <Input
                        label="Rejection reason (required to reject)"
                        maxLength={500}
                        minLength={5}
                        onChange={(event) =>
                          setRejectionDrafts((current) => ({
                            ...current,
                            [request.id]: event.target.value,
                          }))
                        }
                        value={rejectionDrafts[request.id] ?? ""}
                      />
                      <Button
                        disabled={returnActionId !== null}
                        onClick={() => void decideReturn(request, "approve")}
                        type="button"
                      >
                        {returnActionId === request.id
                          ? "Processing..."
                          : "Approve and refund"}
                      </Button>
                      <Button
                        disabled={returnActionId !== null}
                        onClick={() => void decideReturn(request, "reject")}
                        type="button"
                        variant="outline"
                      >
                        Reject
                      </Button>
                    </div>
                  ) : null}
                  {request.status === "refund_pending" ||
                  request.status === "refund_failed" ? (
                    <Button
                      className="justify-self-start"
                      disabled={returnActionId !== null}
                      onClick={() => void refreshRefund(request)}
                      type="button"
                      variant="outline"
                    >
                      {returnActionId === request.id
                        ? "Checking..."
                        : "Refresh Razorpay refund status"}
                    </Button>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
