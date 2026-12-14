"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ApiError } from "@/lib/api/client";
import {
  createProductReview,
  deleteProductReview,
  getMyProductReview,
  getProductReviews,
  updateProductReview,
} from "@/lib/api/reviews";
import { formatOrderDate } from "@/components/orders/order-summary";
import { getLoginPath } from "@/lib/auth/redirects";
import type { ProductReview, ProductReviewList } from "@/types/phase6";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") {
    return error.detail;
  }
  if (error instanceof TypeError) {
    return "Could not reach the reviews service. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "Reviews could not be loaded.";
}

export function ProductReviews({ productId }: { productId: number }) {
  const { sessionActive, signOut, status: authStatus, user } = useAuth();
  const [list, setList] = useState<ProductReviewList | null>(null);
  const [myReview, setMyReview] = useState<ProductReview | null>(null);
  const [resource, setResource] = useState<{
    requestKey: string;
    status: "loading" | "ready" | "error";
    error: string | null;
  }>({ requestKey: "", status: "loading", error: null });
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [pagePending, setPagePending] = useState(false);
  const [rating, setRating] = useState("5");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const customerId =
    authStatus === "authenticated" && user?.role === "customer"
      ? user.id
      : null;
  const isCustomer = customerId !== null;
  const requestKey = `${productId}:${customerId ?? "guest"}:${reloadVersion}`;
  const status =
    resource.requestKey === requestKey ? resource.status : "loading";
  const error =
    resource.requestKey === requestKey ? resource.error : null;

  const reload = useCallback(() => {
    setReloadVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const requests: [
      Promise<ProductReviewList>,
      Promise<ProductReview | null>,
    ] = [
      getProductReviews(productId, { page: 1, signal: controller.signal }),
      isCustomer && sessionActive
        ? getMyProductReview(sessionActive, productId, controller.signal)
        : Promise.resolve(null),
    ];

    void Promise.all(requests)
      .then(([reviews, ownReview]) => {
        if (active) {
          setList(reviews);
          setMyReview(ownReview);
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
          error: errorMessage(cause),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    sessionActive,
    isCustomer,
    productId,
    reloadVersion,
    requestKey,
    signOut,
  ]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionActive || !isCustomer) {
      setActionError("Sign in with a customer account to write a review.");
      return;
    }
    if (!body.trim() || body.trim().length > 2000) {
      setActionError("Review text must be between 1 and 2000 characters.");
      return;
    }

    setActionPending(true);
    setActionError(null);
    try {
      const saved = editing && myReview
        ? await updateProductReview(sessionActive, myReview.id, {
            rating: Number(rating),
            body: body.trim(),
          })
        : await createProductReview(sessionActive, {
            product_id: productId,
            rating: Number(rating),
            body: body.trim(),
          });
      setMyReview(saved);
      setBody("");
      setEditing(false);
      reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(errorMessage(cause));
      }
    } finally {
      setActionPending(false);
    }
  }

  async function handleDelete() {
    if (!sessionActive || !myReview) {
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      await deleteProductReview(sessionActive, myReview.id);
      setMyReview(null);
      setBody("");
      setEditing(false);
      reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        signOut();
      } else {
        setActionError(errorMessage(cause));
      }
    } finally {
      setActionPending(false);
    }
  }

  async function loadMore() {
    if (!list || pagePending || list.page >= list.total_pages) {
      return;
    }
    setPagePending(true);
    setActionError(null);
    try {
      const next = await getProductReviews(productId, {
        page: list.page + 1,
        pageSize: list.page_size,
      });
      setList((current) =>
        current
          ? {
              ...next,
              items: [...current.items, ...next.items],
            }
          : next,
      );
    } catch (cause) {
      setActionError(errorMessage(cause));
    } finally {
      setPagePending(false);
    }
  }

  function beginEdit() {
    if (!myReview) {
      return;
    }
    setRating(String(myReview.rating));
    setBody(myReview.body);
    setEditing(true);
    setActionError(null);
  }

  if (status === "loading") {
    return <LoadingIndicator label="Loading customer reviews..." />;
  }

  if (status === "error") {
    return (
      <div className="grid gap-4">
        <ErrorState
          title="Reviews could not be loaded"
          message={error ?? "Try again in a moment."}
        />
        <Button className="justify-self-start" onClick={reload} variant="outline">
          Retry
        </Button>
      </div>
    );
  }

  if (!list) {
    return null;
  }

  return (
    <section aria-labelledby="product-reviews-heading" className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            className="text-2xl font-semibold tracking-tight text-foreground"
            id="product-reviews-heading"
          >
            Customer reviews
          </h2>
          <p className="mt-2 text-sm text-muted">
            {list.total > 0
              ? `${list.average_rating ?? "—"} out of 5 · ${list.total} verified review${list.total === 1 ? "" : "s"}`
              : "No customer reviews yet."}
          </p>
        </div>
      </div>

      {list.items.length === 0 ? (
        <EmptyState
          title="Be the first to share feedback"
          description="Reviews are available to customers with a delivered purchase."
        />
      ) : (
        <ul className="grid gap-3">
          {list.items.map((review) => (
            <li key={review.id}>
              <Card className="grid gap-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    aria-label={`${review.rating} out of 5 stars`}
                    className="font-semibold text-foreground"
                  >
                    {review.rating} / 5
                  </p>
                  <p className="text-xs text-muted">
                    Verified purchase · {formatOrderDate(review.created_at)}
                  </p>
                </div>
                <p className="whitespace-pre-line break-words leading-7 text-foreground/80">
                  {review.body}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {list.page < list.total_pages ? (
        <div className="grid gap-3 justify-items-start">
          {actionError ? (
            <p className="text-sm text-red-700" role="alert">
              {actionError}
            </p>
          ) : null}
          <Button
            disabled={pagePending}
            onClick={() => void loadMore()}
            variant="outline"
          >
            {pagePending ? "Loading reviews..." : "Load more reviews"}
          </Button>
        </div>
      ) : null}

      <Card className="grid gap-4 p-5 sm:p-7">
        {myReview && !editing ? (
          <>
            <div>
              <h3 className="text-lg font-semibold text-foreground">
                Your review
              </h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                {myReview.rating} / 5 · {myReview.body}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={beginEdit} variant="outline">
                Edit review
              </Button>
              <Button
                disabled={actionPending}
                onClick={() => void handleDelete()}
                variant="ghost"
              >
                {actionPending ? "Removing..." : "Delete review"}
              </Button>
            </div>
          </>
        ) : isCustomer ? (
          <>
            <div>
              <h3 className="text-lg font-semibold text-foreground">
                {editing ? "Edit your review" : "Write a review"}
              </h3>
              <p className="mt-1 text-sm leading-6 text-muted">
                Only customers with a delivered purchase can submit a review.
                Sarvify verifies eligibility when you save.
              </p>
            </div>
            <form className="grid gap-4" onSubmit={(event) => void handleSubmit(event)}>
              <label className="grid gap-2 text-sm font-medium text-foreground">
                Rating
                <select
                  className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                  onChange={(event) => setRating(event.target.value)}
                  value={rating}
                >
                  {[5, 4, 3, 2, 1].map((value) => (
                    <option key={value} value={value}>
                      {value} {value === 1 ? "star" : "stars"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-2 text-sm font-medium text-foreground">
                Review
                <textarea
                  className="min-h-28 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm leading-6 text-foreground focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                  maxLength={2000}
                  onChange={(event) => setBody(event.target.value)}
                  required
                  value={body}
                />
              </label>
              {actionError ? (
                <p className="text-sm text-red-700" role="alert">
                  {actionError}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3">
                <Button disabled={actionPending} type="submit">
                  {actionPending
                    ? "Saving..."
                    : editing
                      ? "Save changes"
                      : "Submit review"}
                </Button>
                {editing ? (
                  <Button
                    onClick={() => {
                      setEditing(false);
                      setBody("");
                      setActionError(null);
                    }}
                    type="button"
                    variant="outline"
                  >
                    Cancel
                  </Button>
                ) : null}
              </div>
            </form>
          </>
        ) : (
          <div className="grid gap-3">
            <h3 className="text-lg font-semibold text-foreground">
              Have you bought this product?
            </h3>
            <p className="text-sm leading-6 text-muted">
              Sign in as a customer to check review eligibility for a delivered
              purchase.
            </p>
            <Link
              className="justify-self-start text-sm font-semibold text-brand hover:text-brand-dark"
              href={getLoginPath(`/products/${productId}`)}
            >
              Sign in to review
            </Link>
          </div>
        )}
      </Card>
    </section>
  );
}
