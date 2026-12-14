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
import { useAuth } from "@/components/auth/auth-provider";
import { ApiError } from "@/lib/api/client";
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api/notifications";
import type {
  CustomerNotification,
  NotificationList,
} from "@/types/phase6";

type NotificationStatus = "idle" | "loading" | "ready" | "error";

interface NotificationContextValue {
  items: CustomerNotification[];
  unreadCount: number;
  nextCursor: number | null;
  status: NotificationStatus;
  error: string | null;
  refresh: () => void;
  loadMore: () => Promise<void>;
  markRead: (notificationId: number) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationContext =
  createContext<NotificationContextValue | null>(null);

function messageFor(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") {
    return error.detail;
  }
  if (error instanceof TypeError) {
    return "Could not reach notifications. Check your connection and try again.";
  }
  return error instanceof Error
    ? error.message
    : "Notifications could not be loaded.";
}

export function NotificationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { sessionActive, signOut, status: authStatus, user } = useAuth();
  const customerId =
    authStatus === "authenticated" && user?.role === "customer"
      ? user.id
      : null;

  return (
    <CustomerNotificationProvider
      sessionActive={sessionActive}
      customerId={customerId}
      key={customerId ?? "anonymous"}
      signOut={signOut}
    >
      {children}
    </CustomerNotificationProvider>
  );
}

function CustomerNotificationProvider({
  sessionActive,
  children,
  customerId,
  signOut,
}: {
  sessionActive: boolean;
  children: ReactNode;
  customerId: number | null;
  signOut: () => void;
}) {
  const [resource, setResource] = useState<{
    requestKey: number | null;
    status: NotificationStatus;
    data: NotificationList | null;
    error: string | null;
  }>({
    requestKey: null,
    status: customerId === null ? "idle" : "loading",
    data: null,
    error: null,
  });
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    if (customerId === null || !sessionActive) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void getMyNotifications(sessionActive, { limit: 20, signal: controller.signal })
      .then((data) => {
        if (active) {
          setResource({
            requestKey: reloadVersion,
            status: "ready",
            data,
            error: null,
          });
        }
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          signOut();
          return;
        }
        setResource({
          requestKey: reloadVersion,
          status: "error",
          data: null,
          error: messageFor(error),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionActive, customerId, reloadVersion, signOut]);

  const resourceIsCurrent = resource.requestKey === reloadVersion;
  const currentData = resourceIsCurrent ? resource.data : null;

  const loadMore = useCallback(async () => {
    const current = currentData;
    if (!sessionActive || customerId === null || !current?.next_cursor) {
      return;
    }
    let next: NotificationList;
    try {
      next = await getMyNotifications(sessionActive, {
        limit: 20,
        beforeId: current.next_cursor,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        signOut();
      }
      throw error;
    }
    setResource((state) => {
      if (state.requestKey !== reloadVersion || !state.data) {
        return state;
      }
      const knownIds = new Set(state.data.items.map((item) => item.id));
      return {
        ...state,
        data: {
          ...next,
          items: [
            ...state.data.items,
            ...next.items.filter((item) => !knownIds.has(item.id)),
          ],
        },
      };
    });
  }, [sessionActive, currentData, customerId, reloadVersion, signOut]);

  const markRead = useCallback(
    async (notificationId: number) => {
      if (!sessionActive || customerId === null) {
        throw new Error("An active customer session is required.");
      }
      let updated: CustomerNotification;
      try {
        updated = await markNotificationRead(sessionActive, notificationId);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          signOut();
        }
        throw error;
      }
      setResource((state) => {
        if (state.requestKey !== reloadVersion || !state.data) {
          return state;
        }
        const wasUnread = state.data.items.some(
          (item) => item.id === notificationId && item.read_at === null,
        );
        return {
          ...state,
          data: {
            ...state.data,
            items: state.data.items.map((item) =>
              item.id === notificationId ? updated : item,
            ),
            unread_count: Math.max(
              0,
              state.data.unread_count - (wasUnread ? 1 : 0),
            ),
          },
        };
      });
    },
    [sessionActive, customerId, reloadVersion, signOut],
  );

  const markAllRead = useCallback(async () => {
    if (!sessionActive || customerId === null) {
      throw new Error("An active customer session is required.");
    }
    try {
      await markAllNotificationsRead(sessionActive);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        signOut();
      }
      throw error;
    }
    setResource((state) =>
      state.requestKey !== reloadVersion || !state.data
        ? state
        : {
            ...state,
            data: {
              ...state.data,
              unread_count: 0,
              items: state.data.items.map((item) => ({
                ...item,
                read_at: item.read_at ?? new Date().toISOString(),
              })),
            },
          },
    );
  }, [sessionActive, customerId, reloadVersion, signOut]);

  const refresh = useCallback(
    () => setReloadVersion((version) => version + 1),
    [],
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      items: currentData?.items ?? [],
      unreadCount: currentData?.unread_count ?? 0,
      nextCursor: currentData?.next_cursor ?? null,
      status:
        customerId === null
          ? "idle"
          : resourceIsCurrent
            ? resource.status
            : "loading",
      error: resourceIsCurrent ? resource.error : null,
      refresh,
      loadMore,
      markRead,
      markAllRead,
    }),
    [
      currentData,
      customerId,
      loadMore,
      markAllRead,
      markRead,
      refresh,
      resource.error,
      resource.status,
      resourceIsCurrent,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider.",
    );
  }
  return context;
}
