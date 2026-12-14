"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth, type AuthStatus } from "@/components/auth/auth-provider";
import {
  useProductPreferences,
  type PreferenceActionResult,
} from "@/components/products/product-preferences-provider";
import { ApiError } from "@/lib/api/client";
import {
  addWishlistItem,
  createWishlist,
  deleteWishlist,
  getWishlist,
  getWishlistApiErrorMessage,
  getWishlists,
  mergeGuestWishlist,
  moveWishlistItem,
  removeWishlistItem,
  renameWishlist,
} from "@/lib/api/wishlists";
import type {
  WishlistDetail,
  WishlistMergeResponse,
  WishlistSummary,
} from "@/types/wishlist";

const PENDING_MERGE_KEY = "nexcart.wishlist.pending-merge.v1";

export type WishlistStatus =
  | "loading"
  | "guest"
  | "ready"
  | "error"
  | "unsupported-account";

type SyncStatus = "idle" | "syncing" | "error" | "unavailable";

interface PendingMerge {
  version: 1;
  customerId: number;
  productIds: number[];
  completed: boolean;
}

interface CustomerWishlistState {
  customerId: number;
  status: "loading" | "ready" | "error";
  lists: WishlistSummary[];
  error: string | null;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  unavailableIds: number[];
  accountMismatch: boolean;
}

interface WishlistContextValue {
  status: WishlistStatus;
  error: string | null;
  lists: WishlistSummary[];
  productIds: number[];
  syncStatus: SyncStatus;
  syncMessage: string | null;
  unavailableIds: number[];
  accountMismatch: boolean;
  toggleProduct: (productId: number) => Promise<PreferenceActionResult>;
  addProduct: (
    wishlistId: number,
    productId: number,
  ) => Promise<PreferenceActionResult>;
  removeProduct: (
    wishlistId: number,
    productId: number,
  ) => Promise<PreferenceActionResult>;
  moveProduct: (
    sourceWishlistId: number,
    productId: number,
    targetWishlistId: number,
  ) => Promise<PreferenceActionResult>;
  createList: (name: string) => Promise<PreferenceActionResult>;
  renameList: (
    wishlistId: number,
    name: string,
  ) => Promise<PreferenceActionResult>;
  deleteList: (wishlistId: number) => Promise<PreferenceActionResult>;
  loadList: (
    wishlistId: number,
    page: number,
    pageSize: number,
    signal?: AbortSignal,
  ) => Promise<WishlistDetail>;
  refresh: () => void;
  retryGuestSync: () => void;
  dismissUnavailable: () => PreferenceActionResult;
  clearGuestItems: () => PreferenceActionResult;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

function validIds(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return [
    ...new Set(
      value.filter(
        (id): id is number =>
          typeof id === "number" && Number.isSafeInteger(id) && id > 0,
      ),
    ),
  ].slice(0, 500);
}

function readPendingMerge(): PendingMerge | null {
  const serialized = window.localStorage.getItem(PENDING_MERGE_KEY);
  if (serialized === null) {
    return null;
  }

  const parsed: unknown = JSON.parse(serialized);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("The pending wishlist sync record is invalid.");
  }

  const record = parsed as Record<string, unknown>;
  if (
    record.version !== 1 ||
    typeof record.customerId !== "number" ||
    !Number.isSafeInteger(record.customerId) ||
    record.customerId <= 0 ||
    typeof record.completed !== "boolean" ||
    !Array.isArray(record.productIds)
  ) {
    throw new Error("The pending wishlist sync record is invalid.");
  }

  return {
    version: 1,
    customerId: record.customerId,
    productIds: validIds(record.productIds),
    completed: record.completed,
  };
}

function writePendingMerge(record: PendingMerge): void {
  window.localStorage.setItem(PENDING_MERGE_KEY, JSON.stringify(record));
}

function removePendingMerge(): void {
  window.localStorage.removeItem(PENDING_MERGE_KEY);
}

function summarize(detail: WishlistDetail): WishlistSummary {
  return {
    id: detail.id,
    name: detail.name,
    is_default: detail.is_default,
    item_count: detail.item_count,
    product_ids: detail.product_ids,
    created_at: detail.created_at,
    updated_at: detail.updated_at,
  };
}

function updateSummary(
  lists: WishlistSummary[],
  summary: WishlistSummary,
): WishlistSummary[] {
  const existing = lists.some((list) => list.id === summary.id);
  const updated = existing
    ? lists.map((list) => (list.id === summary.id ? summary : list))
    : [...lists, summary];
  return updated.sort(
    (left, right) =>
      Number(right.is_default) - Number(left.is_default) ||
      right.updated_at.localeCompare(left.updated_at) ||
      left.id - right.id,
  );
}

interface WishlistSessionProps {
  sessionActive: boolean;
  authStatus: AuthStatus;
  customerId: number | null;
  role: string | null;
  signOut: () => void;
  children: ReactNode;
}

function WishlistSession({
  sessionActive,
  authStatus,
  customerId,
  role,
  signOut,
  children,
}: WishlistSessionProps) {
  const {
    clearWishlist,
    error: preferencesError,
    removeWishlistIds,
    status: preferencesStatus,
    toggleWishlist,
    wishlistIds: localWishlistIds,
  } = useProductPreferences();
  const [customerState, setCustomerState] =
    useState<CustomerWishlistState | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [syncRetryVersion, setSyncRetryVersion] = useState(0);
  const customerIdRef = useRef(customerId);
  customerIdRef.current = customerId;

  useEffect(() => {
    if (customerId === null || !sessionActive) {
      return;
    }

    const activeCustomerId = customerId;
    const token = sessionActive;
    const controller = new AbortController();
    let active = true;
    const isCurrentSession = () =>
      active &&
      !controller.signal.aborted &&
      customerIdRef.current === activeCustomerId;

    setCustomerState((previous) => ({
      customerId: activeCustomerId,
      status: "loading",
      lists:
        previous?.customerId === activeCustomerId ? previous.lists : [],
      error: null,
      syncStatus:
        previous?.customerId === activeCustomerId
          ? previous.syncStatus
          : "idle",
      syncMessage:
        previous?.customerId === activeCustomerId
          ? previous.syncMessage
          : null,
      unavailableIds:
        previous?.customerId === activeCustomerId
          ? previous.unavailableIds
          : [],
      accountMismatch:
        previous?.customerId === activeCustomerId
          ? previous.accountMismatch
          : false,
    }));

    async function loadLists() {
      try {
        const lists = await getWishlists(token, controller.signal);
        if (!isCurrentSession()) {
          return;
        }
        setCustomerState({
          customerId: activeCustomerId,
          status: "ready",
          lists,
          error: null,
          syncStatus: "idle",
          syncMessage: null,
          unavailableIds: [],
          accountMismatch: false,
        });
      } catch (error) {
        if (isCurrentSession()) {
          setCustomerState({
            customerId: activeCustomerId,
            status: "error",
            lists: [],
            error: getWishlistApiErrorMessage(error),
            syncStatus: "idle",
            syncMessage: null,
            unavailableIds: [],
            accountMismatch: false,
          });
        }
      }
    }

    void loadLists();
    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionActive, customerId, refreshVersion]);

  const readyCustomerId =
    customerState?.status === "ready" ? customerState.customerId : null;

  useEffect(() => {
    if (
      customerId === null ||
      !sessionActive ||
      readyCustomerId !== customerId ||
      preferencesStatus !== "ready"
    ) {
      return;
    }

    const activeCustomerId = customerId;
    const token = sessionActive;
    const controller = new AbortController();
    let active = true;
    const isCurrentSession = () =>
      active &&
      !controller.signal.aborted &&
      customerIdRef.current === activeCustomerId;

    async function syncGuestItems() {
      try {
        let pending = readPendingMerge();
        if (pending && pending.customerId !== activeCustomerId) {
          setCustomerState((current) =>
            current?.customerId === activeCustomerId
              ? {
                  ...current,
                  syncStatus: "error",
                  syncMessage:
                    "Saved items left by another account remain on this device. Sign in to that account to sync them, or clear the device-only items.",
                  accountMismatch: true,
                }
              : current,
          );
          return;
        }

        if (pending === null && localWishlistIds.length > 0) {
          pending = {
            version: 1,
            customerId: activeCustomerId,
            productIds: [...localWishlistIds],
            completed: false,
          };
          writePendingMerge(pending);
        } else if (pending?.completed) {
          const newIds = localWishlistIds.filter(
            (id) => !pending?.productIds.includes(id),
          );
          if (newIds.length > 0) {
            pending = {
              ...pending,
              productIds: validIds([...pending.productIds, ...newIds]),
              completed: false,
            };
            writePendingMerge(pending);
          }
        }

        if (pending === null) {
          return;
        }
        if (pending.completed) {
          const completedPending = pending;
          setCustomerState((current) =>
            current?.customerId === activeCustomerId
              ? {
                  ...current,
                  syncStatus:
                    completedPending.productIds.length
                      ? "unavailable"
                      : "idle",
                  syncMessage: completedPending.productIds.length
                    ? `${completedPending.productIds.length} saved ${
                        completedPending.productIds.length === 1
                          ? "product is"
                          : "products are"
                      } no longer available and remain on this device only.`
                    : null,
                  unavailableIds: completedPending.productIds,
                }
              : current,
          );
          return;
        }

        const mergeRecord = pending;
        setCustomerState((current) =>
          current?.customerId === activeCustomerId
            ? {
                ...current,
                syncStatus: "syncing",
                syncMessage: "Syncing saved items to your account...",
              }
            : current,
        );

        let merged: WishlistMergeResponse;
        try {
          merged = await mergeGuestWishlist(
            token,
            mergeRecord.productIds,
            controller.signal,
          );
        } catch (error) {
          if (isCurrentSession()) {
            setCustomerState((current) =>
              current?.customerId === activeCustomerId
                ? {
                    ...current,
                    syncStatus: "error",
                    syncMessage: getWishlistApiErrorMessage(error),
                  }
                : current,
            );
          }
          return;
        }

        if (!isCurrentSession()) {
          return;
        }

        const cleanup = removeWishlistIds(
          merged.accepted_product_ids,
        );
        if (!cleanup.ok) {
          setCustomerState((current) =>
            current?.customerId === activeCustomerId
              ? {
                  ...current,
                  lists: updateSummary(
                    current.lists,
                    summarize(merged.wishlist),
                  ),
                  syncStatus: "error",
                  syncMessage: cleanup.message,
                }
              : current,
          );
          return;
        }

        if (merged.unavailable_product_ids.length > 0) {
          writePendingMerge({
            version: 1,
            customerId: activeCustomerId,
            productIds: merged.unavailable_product_ids,
            completed: true,
          });
        } else {
          removePendingMerge();
        }

        setCustomerState((current) =>
          current?.customerId === activeCustomerId
            ? {
                ...current,
                lists: updateSummary(
                  current.lists,
                  summarize(merged.wishlist),
                ),
                syncStatus:
                  merged.unavailable_product_ids.length > 0
                    ? "unavailable"
                    : "idle",
                syncMessage:
                  merged.unavailable_product_ids.length > 0
                    ? `${merged.unavailable_product_ids.length} saved ${
                        merged.unavailable_product_ids.length === 1
                          ? "product is"
                          : "products are"
                      } no longer available and remain on this device only.`
                    : "Your device-saved products were added to your account.",
                unavailableIds: merged.unavailable_product_ids,
                accountMismatch: false,
                error: null,
              }
            : current,
        );
      } catch (error) {
        if (isCurrentSession()) {
          setCustomerState((current) =>
            current?.customerId === activeCustomerId
              ? {
                  ...current,
                  syncStatus: "error",
                  syncMessage: getWishlistApiErrorMessage(error),
                }
              : current,
          );
        }
      }
    }

    void syncGuestItems();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    sessionActive,
    customerId,
    localWishlistIds,
    preferencesStatus,
    readyCustomerId,
    removeWishlistIds,
    syncRetryVersion,
  ]);

  const status: WishlistStatus =
    authStatus === "loading"
      ? "loading"
      : authStatus === "error"
        ? "error"
        : customerId !== null
          ? !sessionActive ||
            customerState?.customerId !== customerId ||
            customerState.status === "loading"
            ? "loading"
            : customerState.status
          : role !== null
            ? "unsupported-account"
            : preferencesStatus === "ready"
              ? "guest"
              : preferencesStatus;

  const lists = useMemo(
    () =>
      customerId !== null && customerState?.customerId === customerId
        ? customerState.lists
        : [],
    [customerId, customerState],
  );
  const productIds = useMemo(
    () =>
      status === "guest"
        ? localWishlistIds
        : status === "ready"
          ? [...new Set(lists.flatMap((list) => list.product_ids))]
          : [],
    [lists, localWishlistIds, status],
  );
  const error =
    status === "error"
      ? customerId !== null && customerState?.customerId === customerId
        ? customerState.error
        : preferencesError
      : customerState?.customerId === customerId
        ? customerState.error
        : null;
  const syncStatus =
    customerId !== null && customerState?.customerId === customerId
      ? customerState.syncStatus
      : "idle";
  const syncMessage =
    customerId !== null && customerState?.customerId === customerId
      ? customerState.syncMessage
      : null;
  const unavailableIds = useMemo(
    () =>
      customerId !== null && customerState?.customerId === customerId
        ? customerState.unavailableIds
        : [],
    [customerId, customerState],
  );
  const accountMismatch =
    customerId !== null &&
    customerState?.customerId === customerId &&
    customerState.accountMismatch;

  const handleServerError = useCallback(
    (error: unknown, ownerId: number): PreferenceActionResult => {
      const message = getWishlistApiErrorMessage(error);
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        signOut();
      }
      setCustomerState((current) =>
        current?.customerId === ownerId
          ? { ...current, error: message }
          : current,
      );
      return { ok: false, message };
    },
    [signOut],
  );

  const toggleProduct = useCallback(
    async (productId: number): Promise<PreferenceActionResult> => {
      if (!Number.isSafeInteger(productId) || productId <= 0) {
        return { ok: false, message: "This product cannot be saved." };
      }
      if (status === "guest") {
        return toggleWishlist(productId);
      }
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (
        status !== "ready" ||
        customerId === null ||
        !sessionActive ||
        !customerState ||
        customerState.customerId !== customerId
      ) {
        return {
          ok: false,
          message:
            status === "unsupported-account"
              ? "Wishlists are available to customer accounts."
              : error ?? "Your wishlist is still loading.",
        };
      }

      const containingLists = customerState.lists.filter((list) =>
        list.product_ids.includes(productId),
      );
      if (containingLists.length > 0) {
        const results = await Promise.allSettled(
          containingLists.map((list) =>
            removeWishlistItem(sessionActive, list.id, productId),
          ),
        );
        if (customerIdRef.current !== customerId) {
          return { ok: false, message: "The active account has changed." };
        }
        if (results.some((result) => result.status === "rejected")) {
          setRefreshVersion((version) => version + 1);
          const failure = results.find(
            (result): result is PromiseRejectedResult =>
              result.status === "rejected",
          );
          return handleServerError(failure?.reason, customerId);
        }
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                error: null,
                lists: current.lists.map((list) =>
                  containingLists.some((saved) => saved.id === list.id)
                    ? {
                        ...list,
                        item_count: Math.max(0, list.item_count - 1),
                        product_ids: list.product_ids.filter(
                          (id) => id !== productId,
                        ),
                      }
                    : list,
                ),
              }
            : current,
        );
        return { ok: true, saved: false };
      }

      const defaultList = customerState.lists.find((list) => list.is_default);
      if (!defaultList) {
        return {
          ok: false,
          message: "Your default wishlist could not be found. Refresh and retry.",
        };
      }

      try {
        const detail = await addWishlistItem(
          sessionActive,
          defaultList.id,
          productId,
        );
        if (customerIdRef.current !== customerId) {
          return { ok: false, message: "The active account has changed." };
        }
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                error: null,
                lists: updateSummary(current.lists, summarize(detail)),
              }
            : current,
        );
        return { ok: true, saved: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [
      sessionActive,
      customerId,
      customerState,
      error,
      handleServerError,
      status,
      syncStatus,
      toggleWishlist,
    ],
  );

  const addProduct = useCallback(
    async (
      wishlistId: number,
      productId: number,
    ): Promise<PreferenceActionResult> => {
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (status !== "ready" || customerId === null || !sessionActive) {
        return { ok: false, message: "Sign in with a customer account first." };
      }
      try {
        const detail = await addWishlistItem(sessionActive, wishlistId, productId);
        if (customerIdRef.current !== customerId) {
          return { ok: false, message: "The active account has changed." };
        }
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                error: null,
                lists: updateSummary(current.lists, summarize(detail)),
              }
            : current,
        );
        return { ok: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [sessionActive, customerId, handleServerError, status, syncStatus],
  );

  const removeProduct = useCallback(
    async (
      wishlistId: number,
      productId: number,
    ): Promise<PreferenceActionResult> => {
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (status !== "ready" || customerId === null || !sessionActive) {
        return { ok: false, message: "Sign in with a customer account first." };
      }
      try {
        await removeWishlistItem(sessionActive, wishlistId, productId);
        if (customerIdRef.current !== customerId) {
          return { ok: false, message: "The active account has changed." };
        }
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                error: null,
                lists: current.lists.map((list) =>
                  list.id === wishlistId
                    ? {
                        ...list,
                        item_count: Math.max(0, list.item_count - 1),
                        product_ids: list.product_ids.filter(
                          (id) => id !== productId,
                        ),
                      }
                    : list,
                ),
              }
            : current,
        );
        return { ok: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [sessionActive, customerId, handleServerError, status, syncStatus],
  );

  const moveProduct = useCallback(
    async (
      sourceWishlistId: number,
      productId: number,
      targetWishlistId: number,
    ): Promise<PreferenceActionResult> => {
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (status !== "ready" || customerId === null || !sessionActive) {
        return { ok: false, message: "Sign in with a customer account first." };
      }
      try {
        const detail = await moveWishlistItem(
          sessionActive,
          sourceWishlistId,
          productId,
          targetWishlistId,
        );
        if (customerIdRef.current !== customerId) {
          return { ok: false, message: "The active account has changed." };
        }
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                error: null,
                lists: updateSummary(
                  current.lists.map((list) =>
                    list.id === sourceWishlistId
                      ? {
                          ...list,
                          item_count: Math.max(0, list.item_count - 1),
                          product_ids: list.product_ids.filter(
                            (id) => id !== productId,
                          ),
                        }
                      : list,
                  ),
                  summarize(detail),
                ),
              }
            : current,
        );
        return { ok: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [sessionActive, customerId, handleServerError, status, syncStatus],
  );

  const createList = useCallback(
    async (name: string): Promise<PreferenceActionResult> => {
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (status !== "ready" || customerId === null || !sessionActive) {
        return { ok: false, message: "Sign in with a customer account first." };
      }
      try {
        const summary = await createWishlist(sessionActive, name);
        setCustomerState((current) =>
          current?.customerId === customerId
            ? { ...current, error: null, lists: updateSummary(current.lists, summary) }
            : current,
        );
        return { ok: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [sessionActive, customerId, handleServerError, status, syncStatus],
  );

  const renameList = useCallback(
    async (
      wishlistId: number,
      name: string,
    ): Promise<PreferenceActionResult> => {
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (status !== "ready" || customerId === null || !sessionActive) {
        return { ok: false, message: "Sign in with a customer account first." };
      }
      try {
        const summary = await renameWishlist(sessionActive, wishlistId, name);
        setCustomerState((current) =>
          current?.customerId === customerId
            ? { ...current, error: null, lists: updateSummary(current.lists, summary) }
            : current,
        );
        return { ok: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [sessionActive, customerId, handleServerError, status, syncStatus],
  );

  const deleteList = useCallback(
    async (wishlistId: number): Promise<PreferenceActionResult> => {
      if (syncStatus === "syncing") {
        return {
          ok: false,
          message: "Wishlist items are syncing. Try again in a moment.",
        };
      }
      if (status !== "ready" || customerId === null || !sessionActive) {
        return { ok: false, message: "Sign in with a customer account first." };
      }
      try {
        await deleteWishlist(sessionActive, wishlistId);
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                error: null,
                lists: current.lists.filter((list) => list.id !== wishlistId),
              }
            : current,
        );
        return { ok: true };
      } catch (error) {
        return handleServerError(error, customerId);
      }
    },
    [sessionActive, customerId, handleServerError, status, syncStatus],
  );

  const loadList = useCallback(
    async (
      wishlistId: number,
      page: number,
      pageSize: number,
      signal?: AbortSignal,
    ): Promise<WishlistDetail> => {
      if (status !== "ready" || !sessionActive) {
        throw new Error("Your account wishlist is not ready to load.");
      }
      try {
        return await getWishlist(
          sessionActive,
          wishlistId,
          page,
          pageSize,
          signal,
        );
      } catch (error) {
        const requestWasAborted =
          signal?.aborted ||
          (error instanceof Error && error.name === "AbortError");
        if (customerId !== null && !requestWasAborted) {
          handleServerError(error, customerId);
        }
        throw error;
      }
    },
    [sessionActive, customerId, handleServerError, status],
  );

  const refresh = useCallback(() => {
    setRefreshVersion((version) => version + 1);
  }, []);

  const retryGuestSync = useCallback(() => {
    setSyncRetryVersion((version) => version + 1);
  }, []);

  const dismissUnavailable = useCallback((): PreferenceActionResult => {
    if (
      customerId === null ||
      syncStatus !== "unavailable" ||
      unavailableIds.length === 0
    ) {
      return { ok: false, message: "There are no unavailable saved items." };
    }

    const result = removeWishlistIds(unavailableIds);
    if (!result.ok) {
      return result;
    }
    try {
      removePendingMerge();
      setCustomerState((current) =>
        current?.customerId === customerId
          ? {
              ...current,
              syncStatus: "idle",
              syncMessage: null,
              unavailableIds: [],
            }
          : current,
      );
      return { ok: true };
    } catch {
      return {
        ok: false,
        message:
          "Unavailable saved items were removed from this device, but the sync record could not be cleared. Retry or clear browser storage before switching accounts.",
      };
    }
  }, [
    customerId,
    removeWishlistIds,
    syncStatus,
    unavailableIds,
  ]);

  const clearGuestItems = useCallback((): PreferenceActionResult => {
    const result = clearWishlist();
    if (!result.ok) {
      return result;
    }
    try {
      removePendingMerge();
      if (customerId !== null) {
        setCustomerState((current) =>
          current?.customerId === customerId
            ? {
                ...current,
                syncStatus: "idle",
                syncMessage: null,
                unavailableIds: [],
                accountMismatch: false,
              }
            : current,
        );
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        message:
          "Device-only items were cleared, but the pending sync record could not be removed. Do not switch accounts until storage is available.",
      };
    }
  }, [clearWishlist, customerId]);

  const value = useMemo<WishlistContextValue>(
    () => ({
      status,
      error,
      lists,
      productIds,
      syncStatus,
      syncMessage,
      unavailableIds,
      accountMismatch,
      toggleProduct,
      addProduct,
      removeProduct,
      moveProduct,
      createList,
      renameList,
      deleteList,
      loadList,
      refresh,
      retryGuestSync,
      dismissUnavailable,
      clearGuestItems,
    }),
    [
      accountMismatch,
      addProduct,
      clearGuestItems,
      createList,
      deleteList,
      dismissUnavailable,
      error,
      lists,
      loadList,
      moveProduct,
      productIds,
      refresh,
      removeProduct,
      renameList,
      retryGuestSync,
      status,
      syncMessage,
      syncStatus,
      toggleProduct,
      unavailableIds,
    ],
  );

  return (
    <WishlistContext.Provider value={value}>
      {children}
    </WishlistContext.Provider>
  );
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const customerId =
    auth.status === "authenticated" && auth.user?.role === "customer"
      ? auth.user.id
      : null;
  const sessionKey =
    customerId !== null
      ? `customer:${customerId}`
      : `auth:${auth.status}:${auth.user?.role ?? "none"}:${auth.user?.id ?? "none"}`;

  return (
    <WishlistSession
      key={sessionKey}
      sessionActive={auth.sessionActive}
      authStatus={auth.status}
      customerId={customerId}
      role={auth.user?.role ?? null}
      signOut={auth.signOut}
    >
      {children}
    </WishlistSession>
  );
}

export function useWishlist(): WishlistContextValue {
  const context = useContext(WishlistContext);
  if (!context) {
    throw new Error("useWishlist must be used within a WishlistProvider.");
  }
  return context;
}
