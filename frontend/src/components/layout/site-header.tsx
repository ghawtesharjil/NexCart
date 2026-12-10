"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart } from "@/components/cart/cart-provider";
import { useOrderSession } from "@/components/orders/order-session-provider";
import { useNotifications } from "@/components/notifications/notification-provider";
import { ProductSearchBox } from "@/components/products/product-search-box";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";

const customerNavigation = [
  { href: "/#top", label: "Home" },
  { href: "/products", label: "Products" },
  { href: "/wishlist", label: "Wishlist" },
  { href: "/cart", label: "Shopping cart" },
  { href: "/returns", label: "Returns" },
  { href: "/about", label: "About" },
];

const publicNavigation = [
  { href: "/#top", label: "Home" },
  { href: "/products", label: "Products" },
  { href: "/about", label: "About" },
];

const guestNavigation = [
  { href: "/#top", label: "Home" },
  { href: "/products", label: "Products" },
  { href: "/wishlist", label: "Wishlist" },
  { href: "/about", label: "About" },
];

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const router = useRouter();
  const { signOut, status, user } = useAuth();
  const { itemCount, status: cartStatus } = useCart();
  const { clearRecentOrder } = useOrderSession();
  const { unreadCount } = useNotifications();
  const visibleCartCount =
    cartStatus === "loaded" && itemCount > 0 ? itemCount : null;
  const isCustomer =
    status === "authenticated" && user?.role === "customer";
  const isVendor = status === "authenticated" && user?.role === "vendor";
  const isAdmin = status === "authenticated" && user?.role === "admin";
  const showCartShortcut = !isVendor && !isAdmin;
  const navigation = isCustomer
    ? customerNavigation
    : isVendor
      ? [
          ...publicNavigation,
          {
            href: "/vendor",
            label:
              user?.vendor_status === "approved"
                ? "Vendor dashboard"
                : "Vendor status",
          },
          ...(user?.is_active && user.vendor_status === "approved"
            ? [{ href: "/vendor/products", label: "Manage Products" }]
            : []),
          { href: "/vendor/profile", label: "Vendor profile" },
        ]
      : isAdmin
        ? [...publicNavigation, { href: "/admin", label: "Admin" }]
        : status === "unauthenticated"
          ? [
              ...guestNavigation,
              { href: "/cart", label: "Shopping cart" },
            ]
          : [...publicNavigation, { href: "/cart", label: "Shopping cart" }];
  const mobileNavigation = navigation.filter((item) => item.href !== "/cart");

  function handleSignOut() {
    clearRecentOrder();
    signOut();
    setMenuOpen(false);
    router.push("/");
  }

  function renderAuthLinks(mobile = false) {
    if (status === "loading") {
      return (
        <span
          aria-label="Restoring customer session"
          className={`h-9 w-28 animate-pulse rounded-xl bg-soft ${mobile ? "mx-3 my-2" : ""}`}
        />
      );
    }

    if (status === "authenticated" && user?.role === "customer") {
      return (
        <>
          <Link
            href="/notifications"
            aria-label={
              unreadCount > 0
                ? `Notifications, ${unreadCount} unread`
                : "Notifications"
            }
            onClick={() => setMenuOpen(false)}
            className={
              mobile
                ? "rounded-lg px-3 py-3 text-sm font-medium text-foreground hover:bg-soft"
                : "text-sm font-semibold text-foreground transition hover:text-brand"
            }
          >
            Notifications
            {unreadCount > 0 ? (
              <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 py-0.5 text-xs font-semibold text-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            ) : null}
          </Link>
          <Link
            href="/orders"
            onClick={() => setMenuOpen(false)}
            className={
              mobile
                ? "rounded-lg px-3 py-3 text-sm font-medium text-foreground hover:bg-soft"
                : "text-sm font-semibold text-foreground transition hover:text-brand"
            }
          >
            My Orders
          </Link>
          <Link
            href="/account"
            onClick={() => setMenuOpen(false)}
            className={
              mobile
                ? "rounded-lg px-3 py-3 text-sm font-medium text-foreground hover:bg-soft"
                : "text-sm font-semibold text-foreground transition hover:text-brand"
            }
          >
            My account
          </Link>
          <Button
            onClick={handleSignOut}
            variant={mobile ? "outline" : "ghost"}
            className={mobile ? "mt-2 w-full" : ""}
          >
            Log out
          </Button>
        </>
      );
    }

    if (status === "authenticated" && user) {
      return (
        <Button
          onClick={handleSignOut}
          variant={mobile ? "outline" : "ghost"}
          className={mobile ? "mt-2 w-full" : ""}
        >
          Log out
        </Button>
      );
    }

    return (
      <>
        <Link
          href="/login"
          onClick={() => setMenuOpen(false)}
          className={
            mobile
              ? "rounded-lg px-3 py-3 text-sm font-medium text-foreground hover:bg-soft"
              : "text-sm font-semibold text-foreground transition hover:text-brand"
          }
        >
          Login
        </Link>
        <Link
          href="/register"
          onClick={() => setMenuOpen(false)}
          className={
            mobile
              ? "mt-2 rounded-xl bg-conversion px-4 py-3 text-center text-sm font-semibold text-white hover:bg-conversion-dark"
              : "rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark"
          }
        >
          Register
        </Link>
      </>
    );
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-surface/90 shadow-[0_12px_32px_-28px_rgba(25,38,30,0.55)] backdrop-blur-xl">
      <div className="border-b border-white/10 bg-[#17362a] text-white">
        <Container className="flex min-h-9 items-center justify-center text-center text-xs font-medium text-white/85">
          <p>Discover independent sellers on NexCart.</p>
        </Container>
      </div>
      <Container className="flex min-h-[76px] flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3">
        <Link
          href="/#top"
          aria-label="NexCart home"
          className="inline-flex shrink-0 items-center gap-2.5 rounded-lg"
        >
          <span
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand to-brand-dark text-sm font-bold text-white shadow-[0_6px_16px_-8px_rgba(23,98,75,0.7)]"
          >
            N
          </span>
          <span className="font-editorial text-xl tracking-[-0.02em] text-foreground sm:text-2xl">
            NexCart<span className="text-brand">.</span>
          </span>
        </Link>

        <ProductSearchBox className="order-3 w-full lg:order-0 lg:min-w-0 lg:max-w-md lg:flex-1" />

        <nav
          aria-label="Main navigation"
          className="hidden w-full flex-wrap items-center justify-center gap-x-2 gap-y-2 border-t border-border/80 pt-3 lg:order-1 lg:flex xl:gap-x-3"
        >
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-label={
                item.href === "/cart" && visibleCartCount !== null
                  ? `Shopping cart, ${visibleCartCount} items`
                  : item.label
              }
              className="rounded-full px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-soft hover:text-brand"
            >
              {item.label}
              {item.href === "/cart" && visibleCartCount !== null ? (
                <span
                  aria-hidden="true"
                  className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-soft px-1.5 py-0.5 text-xs font-semibold text-brand"
                >
                  {visibleCartCount}
                </span>
              ) : null}
            </Link>
          ))}
          <div className="flex items-center gap-4 border-l border-border/80 pl-4">
            {renderAuthLinks()}
          </div>
        </nav>

        <div className="flex items-center gap-2 lg:hidden">
          {showCartShortcut ? (
            <Link
              href="/cart"
              aria-label={
                visibleCartCount !== null
                  ? `Shopping cart, ${visibleCartCount} items`
                  : "Shopping cart"
              }
              className="relative inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-semibold text-foreground transition hover:bg-soft"
            >
              Cart
              {visibleCartCount !== null ? (
                <span
                  aria-hidden="true"
                  className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 py-0.5 text-xs font-semibold text-white"
                >
                  {visibleCartCount}
                </span>
              ) : null}
            </Link>
          ) : null}
          <Button
            aria-controls="mobile-navigation"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="h-10 w-10 px-0"
            onClick={() => setMenuOpen((open) => !open)}
            variant="outline"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              {menuOpen ? (
                <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
              ) : (
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </Button>
        </div>
      </Container>

      {menuOpen && (
        <nav
          id="mobile-navigation"
          aria-label="Mobile navigation"
          className="border-t border-border/80 bg-surface/95 px-5 py-3 shadow-lg backdrop-blur-xl lg:hidden"
        >
          <div className="mx-auto flex max-w-7xl flex-col">
            {mobileNavigation.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                aria-label={
                  item.href === "/cart" && visibleCartCount !== null
                    ? `Shopping cart, ${visibleCartCount} items`
                    : item.label
                }
                className="rounded-xl px-3 py-3 text-sm font-medium text-foreground transition-colors hover:bg-soft"
              >
                {item.label}
                {item.href === "/cart" && visibleCartCount !== null ? (
                  <span
                    aria-hidden="true"
                    className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-soft px-1.5 py-0.5 text-xs font-semibold text-brand"
                  >
                    {visibleCartCount}
                  </span>
                ) : null}
              </Link>
            ))}
            <div className="mt-2 flex flex-col">{renderAuthLinks(true)}</div>
          </div>
        </nav>
      )}
    </header>
  );
}
