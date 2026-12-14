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
import { ApiError } from "@/lib/api/client";
import {
  addCartItem,
  clearCart,
  getCart,
  getCartApiErrorMessage,
  removeCartItem,
  updateCartItem,
} from "@/lib/api/cart";
import { useAuth, type AuthStatus } from "@/components/auth/auth-provider";
import type { CartResponse } from "@/types/cart";

type CartLoadState =
  | { status: "loading" }
  | { status: "loaded"; cart: CartResponse }
  | { status: "error"; message: string };

export type CartContextStatus =
  | "loading"
  | "loaded"
  | "error"
  | "unauthenticated"
  | "auth-error";

export interface CartNotice {
  kind: "success" | "warning";
  message: string;
}

interface CartContextValue {
  cart: CartResponse | null;
  status: CartContextStatus;
  error: string | null;
  itemCount: number;
  isMutating: boolean;
  isCartDrawerOpen: boolean;
  openCartDrawer: () => void;
  closeCartDrawer: () => void;
  cartNotice: CartNotice | null;
  setCartNotice: (notice: CartNotice | null) => void;
  refreshCart: () => Promise<CartResponse>;
  addItem: (productId: number, quantity: number) => Promise<CartResponse>;
  updateItem: (itemId: number, quantity: number) => Promise<CartResponse>;
  removeItem: (itemId: number) => Promise<CartResponse>;
  clearItems: () => Promise<CartResponse>;
}

const CartContext = createContext<CartContextValue | null>(null);

interface CartSessionProps {
  sessionActive: boolean;
  authenticated: boolean;
  authStatus: AuthStatus;
  sessionMessage: string | null;
  signOut: () => void;
  children: ReactNode;
}

function CartSession({
  sessionActive,
  authenticated,
  authStatus,
  children,
  sessionMessage,
  signOut,
}: CartSessionProps) {
  const [loadState, setLoadState] = useState<CartLoadState>({
    status: "loading",
  });
  const [isMutating, setIsMutating] = useState(false);
  const [cartNotice, setCartNotice] = useState<CartNotice | null>(null);
  const [isCartDrawerOpen, setCartDrawerOpen] = useState(false);
  const loadControllerRef = useRef<AbortController | null>(null);
  const mutationControllerRef = useRef<AbortController | null>(null);
  const loadSequenceRef = useRef(0);
  const mutationInProgressRef = useRef(false);

  const loadCart = useCallback(
    async (showLoading: boolean): Promise<CartResponse> => {
      if (!authenticated || !sessionActive) {
        throw new Error("Sign in with a customer account to access the cart.");
      }

      loadControllerRef.current?.abort();
      const controller = new AbortController();
      const requestSequence = ++loadSequenceRef.current;
      loadControllerRef.current = controller;

      if (showLoading) {
        setLoadState({ status: "loading" });
      }

      try {
        const cart = await getCart(sessionActive, controller.signal);
        if (
          !controller.signal.aborted &&
          requestSequence === loadSequenceRef.current
        ) {
          setLoadState({ status: "loaded", cart });
        }
        return cart;
      } catch (error) {
        if (!controller.signal.aborted) {
          if (
            error instanceof ApiError &&
            [401, 403].includes(error.status)
          ) {
            signOut();
          }

          if (requestSequence === loadSequenceRef.current) {
            setLoadState({
              status: "error",
              message: getCartApiErrorMessage(error),
            });
          }
        }
        throw error;
      } finally {
        if (loadControllerRef.current === controller) {
          loadControllerRef.current = null;
        }
      }
    },
    [sessionActive, authenticated, signOut],
  );

  useEffect(() => {
    if (!authenticated || !sessionActive) {
      return;
    }

    let active = true;
    void Promise.resolve()
      .then(() => (active ? loadCart(false) : undefined))
      .catch(() => undefined);
    return () => {
      active = false;
      loadControllerRef.current?.abort();
      loadSequenceRef.current += 1;
    };
  }, [sessionActive, authenticated, loadCart]);

  useEffect(
    () => () => {
      mutationControllerRef.current?.abort();
    },
    [],
  );

  const refreshCart = useCallback(
    () => loadCart(true),
    [loadCart],
  );
  const openCartDrawer = useCallback(() => setCartDrawerOpen(true), []);
  const closeCartDrawer = useCallback(() => setCartDrawerOpen(false), []);

  const runMutation = useCallback(
    async (
      request: (
        sessionActive: boolean,
        signal: AbortSignal,
      ) => Promise<CartResponse>,
    ): Promise<CartResponse> => {
      if (!authenticated || !sessionActive) {
        throw new Error("Sign in with a customer account to access the cart.");
      }

      if (mutationInProgressRef.current) {
        throw new Error("A cart update is already in progress.");
      }

      loadControllerRef.current?.abort();
      loadSequenceRef.current += 1;
      mutationInProgressRef.current = true;
      setIsMutating(true);
      const controller = new AbortController();
      mutationControllerRef.current = controller;

      try {
        const cart = await request(sessionActive, controller.signal);
        if (!controller.signal.aborted) {
          setLoadState({ status: "loaded", cart });
        }
        return cart;
      } catch (error) {
        if (
          !controller.signal.aborted &&
          error instanceof ApiError &&
          [401, 403].includes(error.status)
        ) {
          signOut();
        }
        throw error;
      } finally {
        if (mutationControllerRef.current === controller) {
          mutationControllerRef.current = null;
        }
        mutationInProgressRef.current = false;
        if (!controller.signal.aborted) {
          setIsMutating(false);
        }
      }
    },
    [sessionActive, authenticated, signOut],
  );

  const addItem = useCallback(
    (productId: number, quantity: number) =>
      runMutation((token, signal) =>
        addCartItem(
          token,
          { product_id: productId, quantity },
          signal,
        ),
      ),
    [runMutation],
  );

  const updateItem = useCallback(
    (itemId: number, quantity: number) =>
      runMutation((token, signal) =>
        updateCartItem(token, itemId, { quantity }, signal),
      ),
    [runMutation],
  );

  const removeItem = useCallback(
    (itemId: number) =>
      runMutation((token, signal) => removeCartItem(token, itemId, signal)),
    [runMutation],
  );

  const clearItems = useCallback(
    () => runMutation((token, signal) => clearCart(token, signal)),
    [runMutation],
  );

  let status: CartContextStatus;
  if (authenticated) {
    status = loadState.status;
  } else if (authStatus === "loading") {
    status = "loading";
  } else if (authStatus === "error") {
    status = "auth-error";
  } else if (authStatus === "authenticated") {
    status = "auth-error";
  } else {
    status = "unauthenticated";
  }

  const cart =
    authenticated && loadState.status === "loaded" ? loadState.cart : null;
  const error =
    status === "error"
      ? loadState.status === "error"
        ? loadState.message
        : null
      : status === "auth-error"
        ? sessionMessage
        : null;
  const itemCount =
    cart?.items.reduce((count, item) => count + item.quantity, 0) ?? 0;

  const value = useMemo(
    () => ({
      cart,
      status,
      error,
      itemCount,
      isMutating,
      isCartDrawerOpen,
      openCartDrawer,
      closeCartDrawer,
      cartNotice,
      setCartNotice,
      refreshCart,
      addItem,
      updateItem,
      removeItem,
      clearItems,
    }),
    [
      addItem,
      cart,
      clearItems,
      error,
      isMutating,
      isCartDrawerOpen,
      openCartDrawer,
      closeCartDrawer,
      itemCount,
      cartNotice,
      setCartNotice,
      refreshCart,
      removeItem,
      status,
      updateItem,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const customerId =
    auth.status === "authenticated" && auth.user?.role === "customer"
      ? auth.user.id
      : null;
  const authenticated = customerId !== null && auth.sessionActive;
  const sessionKey =
    customerId === null ? `auth:${auth.status}` : `customer:${customerId}`;

  return (
    <CartSession
      key={sessionKey}
      sessionActive={auth.sessionActive}
      authenticated={authenticated}
      authStatus={auth.status}
      sessionMessage={auth.sessionMessage}
      signOut={auth.signOut}
    >
      {children}
    </CartSession>
  );
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider.");
  }
  return context;
}
