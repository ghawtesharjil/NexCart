"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";

export function CustomerWishlistLink({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { status, user } = useAuth();
  const canViewWishlist =
    status === "unauthenticated" ||
    (status === "authenticated" && user?.role === "customer");

  if (!canViewWishlist) {
    return null;
  }

  return (
    <Link className={className} href="/wishlist">
      {children}
    </Link>
  );
}
