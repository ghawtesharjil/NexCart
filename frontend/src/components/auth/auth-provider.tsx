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
import { ApiError, apiClient } from "@/lib/api/client";
import { AUTH_ENDPOINTS } from "@/lib/api/endpoints";
import { getAuthErrorMessage } from "@/lib/auth/messages";
import type { UserResponse, UserRole } from "@/types/auth";

export type AuthStatus =
  | "loading"
  | "authenticated"
  | "unauthenticated"
  | "error";

interface AuthContextValue {
  sessionActive: boolean;
  status: AuthStatus;
  user: UserResponse | null;
  sessionMessage: string | null;
  accountUnavailable: boolean;
  signIn: () => Promise<UserResponse>;
  signOut: () => void;
  updateProfile: (profile: UserResponse) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isUserRole(role: unknown): role is UserRole {
  return role === "customer" || role === "vendor" || role === "admin";
}

export function AuthProvider({
  children,
  hasSessionCookie = true,
}: {
  children: ReactNode;
  hasSessionCookie?: boolean;
}) {
  const [status, setStatus] = useState<AuthStatus>(
    hasSessionCookie ? "loading" : "unauthenticated",
  );
  const [user, setUser] = useState<UserResponse | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [accountUnavailable, setAccountUnavailable] = useState(false);

  const loadSession = useCallback(async () => {
    const profile = await apiClient.get<UserResponse>(AUTH_ENDPOINTS.me);
    if (!profile || !isUserRole(profile.role)) {
      throw new Error("The backend did not return a valid account profile.");
    }
    if (!profile.is_active) {
      throw new ApiError(403, undefined, "This account is inactive.");
    }
    return profile;
  }, []);

  useEffect(() => {
    if (!hasSessionCookie) {
      return;
    }

    let active = true;

    void loadSession()
      .then((profile) => {
        if (!active) {
          return;
        }
        setUser(profile);
        setSessionMessage(null);
        setAccountUnavailable(false);
        setStatus("authenticated");
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        if (error instanceof ApiError && [401, 403].includes(error.status)) {
          setUser(null);
          setAccountUnavailable(error.status === 403);
          setStatus("unauthenticated");
          setSessionMessage(
            error.status === 403
              ? "This account is inactive and cannot access protected pages."
              : null,
          );
          return;
        }

        setAccountUnavailable(false);
        setStatus("error");
        setSessionMessage(
          getAuthErrorMessage(
            error,
            "We couldn't verify your session. Check your connection and try again.",
          ),
        );
      });

    return () => {
      active = false;
    };
  }, [hasSessionCookie, loadSession]);

  const signIn = useCallback(async () => {
    setUser(null);
    setSessionMessage(null);
    setAccountUnavailable(false);
    setStatus("loading");

    try {
      const profile = await loadSession();
      setUser(profile);
      setStatus("authenticated");
      return profile;
    } catch (error) {
      setUser(null);
      const unavailable =
        error instanceof ApiError && error.status === 403;
      setAccountUnavailable(unavailable);
      setStatus("unauthenticated");
      setSessionMessage(
        unavailable
          ? "This account is inactive and cannot access protected pages."
          : null,
      );
      throw error;
    }
  }, [loadSession]);

  const signOut = useCallback(() => {
    setUser(null);
    setAccountUnavailable(false);
    setStatus("unauthenticated");
    setSessionMessage(null);

    void apiClient.post<void>(AUTH_ENDPOINTS.logout).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      setSessionMessage(
        "You were signed out on this page, but the server could not confirm logout. Close this tab and retry if the session remains active.",
      );
    });
  }, []);

  const updateProfile = useCallback(
    (profile: UserResponse) => {
      if (!user || profile.id !== user.id || profile.role !== user.role) {
        throw new Error("The updated profile does not match the active account.");
      }
      setUser(profile);
    },
    [user],
  );

  const value = useMemo(
    () => ({
      sessionActive: status === "authenticated",
      status,
      user,
      sessionMessage,
      accountUnavailable,
      signIn,
      signOut,
      updateProfile,
    }),
    [
      accountUnavailable,
      sessionMessage,
      signIn,
      signOut,
      status,
      updateProfile,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
