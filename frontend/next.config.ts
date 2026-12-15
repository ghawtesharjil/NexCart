import type { NextConfig } from "next";
import { resolveApiBaseUrl } from "./src/lib/api/url-config";

const apiBaseUrl = resolveApiBaseUrl({
  apiUrl: process.env.NEXT_PUBLIC_API_URL,
  legacyApiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
  runtimeMode: process.env.NODE_ENV ?? "",
});

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), geolocation=(), microphone=()",
  },
];

if (process.env.NODE_ENV === "production") {
  securityHeaders.push({
    key: "Strict-Transport-Security",
    value: "max-age=31536000",
  });
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [
      {
        source: "/api/cart",
        destination: `${apiBaseUrl}/cart/`,
      },
      {
        source: "/api/orders",
        destination: `${apiBaseUrl}/orders/`,
      },
      {
        source: "/api/returns",
        destination: `${apiBaseUrl}/returns/`,
      },
      {
        source: "/api/wishlists",
        destination: `${apiBaseUrl}/wishlists/`,
      },
      {
        source: "/api/:path*",
        destination: `${apiBaseUrl}/:path*`,
      },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
