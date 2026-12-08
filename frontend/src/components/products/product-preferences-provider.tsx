"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

const STORAGE_KEY = "nexcart.product-preferences.v1";
const MAX_RECENTLY_VIEWED = 12;
const MAX_WISHLIST_ITEMS = 500;

type PreferenceStatus = "loading" | "ready" | "error";

interface ProductPreferences {
  wishlistIds: number[];
  recentlyViewedIds: number[];
}

export type PreferenceActionResult =
  | { ok: true; saved?: boolean }
  | { ok: false; message: string };

interface ProductPreferencesValue extends ProductPreferences {
  status: PreferenceStatus;
  error: string | null;
  toggleWishlist: (productId: number) => PreferenceActionResult;
  removeWishlistIds: (productIds: number[]) => PreferenceActionResult;
  clearWishlist: () => PreferenceActionResult;
  recordRecentlyViewed: (productId: number) => PreferenceActionResult;
  retryLoad: () => void;
}

const EMPTY_PREFERENCES: ProductPreferences = {
  wishlistIds: [],
  recentlyViewedIds: [],
};

const ProductPreferencesContext =
  createContext<ProductPreferencesValue | null>(null);

function readIdList(value: unknown, limit: number): number[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const ids = value.filter(
    (id): id is number =>
      typeof id === "number" && Number.isSafeInteger(id) && id > 0,
  );
  return [...new Set(ids)].slice(0, limit);
}

function decodePreferences(serialized: string | null): ProductPreferences {
  if (serialized === null) {
    return EMPTY_PREFERENCES;
  }

  const parsed: unknown = JSON.parse(serialized);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("Saved product preferences have an invalid format.");
  }

  const preferences = parsed as Record<string, unknown>;
  if (
    !Array.isArray(preferences.wishlistIds) ||
    !Array.isArray(preferences.recentlyViewedIds)
  ) {
    throw new Error("Saved product preferences have an invalid format.");
  }

  return {
    wishlistIds: readIdList(
      preferences.wishlistIds,
      MAX_WISHLIST_ITEMS,
    ),
    recentlyViewedIds: readIdList(
      preferences.recentlyViewedIds,
      MAX_RECENTLY_VIEWED,
    ),
  };
}

function isValidProductId(productId: number): boolean {
  return Number.isSafeInteger(productId) && productId > 0;
}

export function ProductPreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [preferences, setPreferences] =
    useState<ProductPreferences>(EMPTY_PREFERENCES);
  const [status, setStatus] = useState<PreferenceStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  const loadPreferences = useCallback(() => {
    setStatus("loading");
    try {
      const saved = decodePreferences(window.localStorage.getItem(STORAGE_KEY));
      setPreferences(saved);
      setError(null);
      setStatus("ready");
    } catch {
      setError(
        "Saved items are unavailable in this browser. Check storage settings and try again.",
      );
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    let active = true;

    function handleStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) {
        return;
      }

      try {
        setPreferences(decodePreferences(event.newValue));
        setError(null);
        setStatus("ready");
      } catch {
        setError(
          "Saved items could not be read from another browser tab. Reload to try again.",
        );
        setStatus("error");
      }
    }

    window.addEventListener("storage", handleStorage);
    void Promise.resolve().then(() => {
      if (active) {
        loadPreferences();
      }
    });

    return () => {
      active = false;
      window.removeEventListener("storage", handleStorage);
    };
  }, [loadPreferences]);

  const persist = useCallback(
    (next: ProductPreferences): PreferenceActionResult => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setPreferences(next);
        setError(null);
        return { ok: true };
      } catch {
        const message =
          "The change could not be saved on this device. Check browser storage settings and try again.";
        setError(message);
        return { ok: false, message };
      }
    },
    [],
  );

  const toggleWishlist = useCallback(
    (productId: number): PreferenceActionResult => {
      if (!isValidProductId(productId)) {
        return { ok: false, message: "This product cannot be saved." };
      }
      if (status !== "ready") {
        return {
          ok: false,
          message: error ?? "Saved items are still loading.",
        };
      }

      const isSaved = preferences.wishlistIds.includes(productId);
      if (
        !isSaved &&
        preferences.wishlistIds.length >= MAX_WISHLIST_ITEMS
      ) {
        return {
          ok: false,
          message: "This device has reached its saved-items limit.",
        };
      }

      const next: ProductPreferences = {
        ...preferences,
        wishlistIds: isSaved
          ? preferences.wishlistIds.filter((id) => id !== productId)
          : [productId, ...preferences.wishlistIds],
      };
      const result = persist(next);
      return result.ok ? { ok: true, saved: !isSaved } : result;
    },
    [error, persist, preferences, status],
  );

  const clearWishlist = useCallback((): PreferenceActionResult => {
    if (status !== "ready") {
      return {
        ok: false,
        message: error ?? "Saved items are unavailable.",
      };
    }
    return persist({ ...preferences, wishlistIds: [] });
  }, [error, persist, preferences, status]);

  const removeWishlistIds = useCallback(
    (productIds: number[]): PreferenceActionResult => {
      if (status !== "ready") {
        return {
          ok: false,
          message: error ?? "Saved items are unavailable.",
        };
      }

      const removals = new Set(productIds.filter(isValidProductId));
      if (removals.size === 0) {
        return { ok: true };
      }

      return persist({
        ...preferences,
        wishlistIds: preferences.wishlistIds.filter((id) => !removals.has(id)),
      });
    },
    [error, persist, preferences, status],
  );

  const recordRecentlyViewed = useCallback(
    (productId: number): PreferenceActionResult => {
      if (!isValidProductId(productId)) {
        return { ok: false, message: "This product cannot be recorded." };
      }
      if (status !== "ready") {
        return { ok: false, message: "Recently viewed items are unavailable." };
      }
      if (preferences.recentlyViewedIds[0] === productId) {
        return { ok: true };
      }

      return persist({
        ...preferences,
        recentlyViewedIds: [
          productId,
          ...preferences.recentlyViewedIds.filter((id) => id !== productId),
        ].slice(0, MAX_RECENTLY_VIEWED),
      });
    },
    [persist, preferences, status],
  );

  const value = useMemo(
    () => ({
      ...preferences,
      status,
      error,
      toggleWishlist,
      removeWishlistIds,
      clearWishlist,
      recordRecentlyViewed,
      retryLoad: loadPreferences,
    }),
    [
      clearWishlist,
      error,
      loadPreferences,
      preferences,
      recordRecentlyViewed,
      removeWishlistIds,
      status,
      toggleWishlist,
    ],
  );

  return (
    <ProductPreferencesContext.Provider value={value}>
      {children}
    </ProductPreferencesContext.Provider>
  );
}

export function useProductPreferences(): ProductPreferencesValue {
  const context = useContext(ProductPreferencesContext);
  if (!context) {
    throw new Error(
      "useProductPreferences must be used within a ProductPreferencesProvider.",
    );
  }
  return context;
}
