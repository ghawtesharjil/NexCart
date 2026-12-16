import type { Metadata } from "next";
import { headers } from "next/headers";
import { DM_Serif_Display, Geist, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/components/auth/auth-provider";
import { CartProvider } from "@/components/cart/cart-provider";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { OrderSessionProvider } from "@/components/orders/order-session-provider";
import { ProductPreferencesProvider } from "@/components/products/product-preferences-provider";
import { WishlistProvider } from "@/components/products/wishlist-provider";
import { NotificationProvider } from "@/components/notifications/notification-provider";
import { ChatWidget } from "@/components/chat/ChatWidget";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

const dmSerifDisplay = DM_Serif_Display({
  variable: "--font-dm-serif-display",
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Sarvify | Discover your next favourite",
  description:
    "Discover products from independent sellers on Sarvify, a marketplace made for thoughtful shopping.",
};

export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Request-time rendering lets Next attach the proxy's CSP nonce to framework scripts.
  const requestHeaders = await headers();
  const hasSessionCookie =
    requestHeaders
      .get("cookie")
      ?.split(";")
      .some((cookie) => {
        const separator = cookie.indexOf("=");
        return (
          cookie.slice(0, separator).trim() === "sarvify_access" &&
          cookie.slice(separator + 1).trim().length > 0
        );
      }) ?? false;

  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} ${dmSerifDisplay.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <AuthProvider hasSessionCookie={hasSessionCookie}>
          <OrderSessionProvider>
            <CartProvider>
              <ProductPreferencesProvider>
                <WishlistProvider>
                  <NotificationProvider>
                    <a
                      className="sr-only z-50 rounded-lg bg-surface px-4 py-3 font-semibold text-foreground shadow-lg focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:outline-2 focus:outline-offset-2 focus:outline-brand"
                      href="#main-content"
                    >
                      Skip to content
                    </a>
                    <SiteHeader />
                    <CartDrawer />
                    <div
                      id="main-content"
                      className="flex flex-1 flex-col"
                      tabIndex={-1}
                    >
                      {children}
                    </div>
                    <SiteFooter />
                    <ChatWidget />
                  </NotificationProvider>
                </WishlistProvider>
              </ProductPreferencesProvider>
            </CartProvider>
          </OrderSessionProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
