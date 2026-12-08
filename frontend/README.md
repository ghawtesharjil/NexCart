# NexCart frontend

The NexCart frontend is a Next.js App Router application using TypeScript and Tailwind CSS v4. It has a shared responsive app shell and real integrations for customer authentication, product catalog/details, cart, checkout, Razorpay payment verification, customer orders, vendor onboarding/product management, and admin vendor/order/image-cleanup operations. It does not seed or display fake products.

## Local setup

From `frontend/`:

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. To check the project:

```powershell
npm run lint
npm run build
```

`NEXT_PUBLIC_API_BASE_URL` in `.env.local` is the backend's public base URL. `.env.example` contains a local development example. A variable prefixed with `NEXT_PUBLIC_` is included in browser-side code and is **not a secret**; never put credentials, JWT secrets, database credentials, or Razorpay secret keys in it. `.env.local` is ignored by Git.

## API client and types

The centralized client is `src/lib/api/client.ts`. It supports JSON `GET`, `POST`, `PUT`, `PATCH`, and `DELETE` requests, optional explicit Bearer tokens, empty responses, and a consistent `ApiError` with the HTTP status and API detail. It does not store tokens or call endpoints automatically. Import the corresponding request/response interfaces from `src/types/`.

Example using a documented endpoint:

```ts
import { apiClient } from "@/lib/api/client";
import type { UserResponse } from "@/types/auth";

const profile = await apiClient.get<UserResponse>("/auth/me", {
  accessToken,
});
```

## Customer authentication

The customer authentication provider validates every saved session by calling `/auth/me` and accepts only profiles whose actual `role` is `"customer"`. Login stores the verified access token in `sessionStorage` for the current browser tab. This is a temporary frontend-only approach: JavaScript running on the page can read that token, so it remains exposed to XSS and is not equivalent to a secure HttpOnly cookie. No refresh-token or logout API is available; logout clears the tab's stored token locally.

## Current gaps and integration limits

- The catalog endpoint returns the full list and does not support server-side search, filters, sorting, or pagination.
- Product details currently have one optional image and no variants, reviews, seller storefront, or comparison.
- Wishlists, saved addresses, coupons, customer returns, tracking, notifications, recommendations, and AI features are not implemented.
- Vendor order processing/analytics and admin refund/user/catalog-management screens are not implemented. Some related backend routes exist; see the verified matrix.
- The backend currently permits localhost CORS origins only. Configure the deployed frontend origin before production cross-origin requests.
- Razorpay payment verification on the backend is authoritative. A browser checkout callback alone must not be treated as proof that an order is paid.
- Login stores a verified access token in `sessionStorage`, which is readable by JavaScript. No refresh or server-side logout/revocation API is available.

See `docs/frontend-api-contract-matrix.md` for the route-by-route verified contract, `docs/frontend-feature-status.md` for current implementation status, and `docs/frontend-implementation-roadmap.md` for planned phases and dependencies.
