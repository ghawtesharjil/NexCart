# Sarvify frontend

The Sarvify frontend is a Next.js App Router application using TypeScript and Tailwind CSS v4. It has a shared responsive app shell and integrations for cookie-based customer authentication, catalog search/details, cart, checkout, Razorpay verification, customer orders/returns, vendor onboarding/product management, admin operations, and authenticated shopping chat. It does not seed or display fake products.

## Local setup

From `frontend/`:

```powershell
npm ci
npm run dev
```

Open `http://localhost:3000`. Local development defaults the API rewrite target
to `http://localhost:8000`. To override it, set `NEXT_PUBLIC_API_URL` in an
ignored `.env.local` file, for example `http://127.0.0.1:8000`. To check the
project:

```powershell
npm test
npm run lint
npm run build
npx tsc --noEmit
```

`NEXT_PUBLIC_API_URL` is read by the Next.js server for same-origin `/api/*`
rewrites; browser code calls `/api`, not the backend origin directly.
Production and other non-local builds require `NEXT_PUBLIC_API_URL` to be set
explicitly to an HTTPS API URL. Localhost URLs are rejected outside
`NODE_ENV=development` or `NODE_ENV=test`. The legacy
`NEXT_PUBLIC_API_BASE_URL` is accepted only as a local fallback; update
deployments to `NEXT_PUBLIC_API_URL`. Next.js embeds `NEXT_PUBLIC_*` values in
the browser bundle, so set the production value before building and rebuild
after changing it. It is not a secret: never put credentials, JWT secrets,
database credentials, or Razorpay secret keys in it. `.env.local` is ignored
by Git.

The backend uses `APP_ENV=development` and permits
`http://localhost:3000` by default for local development. For every
non-local environment, set `APP_ENV` to an environment name such as
`production` and set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact
HTTPS frontend origins, for example
`https://shop.example.com,https://admin.example.com`. Replace these
placeholders with the actual deployment origins. Do not include paths,
localhost origins, or wildcards. Missing CORS configuration outside local
development fails at startup. Browser API calls normally use the same-origin
Next.js rewrite and HttpOnly cookie session; the backend permits credentials
only for explicitly configured exact origins when direct cross-origin access
is needed.

For a deployment preflight, set the backend variables in its runtime
environment and check the parsed allowlist from `backend/`:

```powershell
$env:APP_ENV = "production"
$env:CORS_ALLOWED_ORIGINS = "https://shop.example.com"
.\venv\Scripts\python.exe -c "from app.core.cors import get_allowed_origins; print(get_allowed_origins())"
```

Then send a CORS preflight to the deployed API, replacing both placeholder
hosts with the deployed values:

```powershell
curl.exe -i -X OPTIONS "https://api.example.com/products/catalog" -H "Origin: https://shop.example.com" -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: authorization,content-type"
```

Confirm the response contains
`Access-Control-Allow-Origin: https://shop.example.com` (not `*`) and permits
the requested method and headers.

## API client and types

The centralized client is `src/lib/api/client.ts`. It supports JSON `GET`,
`POST`, `PUT`, `PATCH`, and `DELETE` requests, same-origin cookies, CSRF
headers, empty responses, and a consistent `ApiError` with the HTTP status and
API detail. It does not expose or store access tokens. Import the
corresponding request/response interfaces from `src/types/`.

Example using a documented endpoint:

```ts
import { apiClient } from "@/lib/api/client";
import type { UserResponse } from "@/types/auth";

const profile = await apiClient.get<UserResponse>("/auth/me");
```

## Customer authentication

The frontend calls the API through the same-origin `/api/*` rewrite, configured with `NEXT_PUBLIC_API_URL` on the Next.js server. Login sets a 30-minute HttpOnly, SameSite=Lax access cookie; JavaScript never receives the JWT. `GET /auth/me` rehydrates the user and role from that cookie. The client obtains a signed double-submit CSRF cookie from `GET /auth/csrf` and sends it in `X-CSRF-Token` on every state-changing request. `POST /auth/logout` clears both cookies. There is no refresh-token rotation; an expired session requires signing in again. Cookies use `Secure` outside local development and on HTTPS.

## Local AI support chat

The authenticated chat widget is mounted in the shared application layout and calls the FastAPI `/api/chat` endpoint using the same-origin cookie session. It provides a local llama.cpp assistant mode and a grounded product/policy mode that retrieves from `product_knowledge` with FastEmbed. The browser never calls a model directly. Chat can include authenticated order/cart context; it cannot execute SQL or perform state-changing actions. The app does not fall back to a hosted model. Apply the required chat-table migration and configure the local model before enabling the assistant mode in a deployment.

## Current gaps and integration limits

- Catalog search, category/price/stock filters, sorting, and pagination use the server-backed catalog API. Managed category taxonomy and merchandising data are not available.
- Product details use one optional image; product variants, a public seller storefront, and comparison are not implemented. Verified-purchase reviews are available.
- Persistent wishlists, coupons, customer return requests, internal order-status history, and in-app notifications are implemented. Saved addresses, carrier tracking/ETAs, and personalized recommendations are not.
- Vendor order views are read-only; vendor fulfillment and analytics are not implemented. Admin user management, general catalog moderation, and reporting remain gaps; see the verified API matrix.
- Browser calls use the same-origin API rewrite. Configure `NEXT_PUBLIC_API_URL` on the Next.js server and keep `CORS_ALLOWED_ORIGINS` as an exact-origin allowlist for direct cross-origin callers.
- Razorpay payment verification on the backend is authoritative. A browser checkout callback alone must not be treated as proof that an order is paid.
- The app applies nonce-based CSP and baseline security headers. Review the external CSP allowlist whenever a script, API, or media host is added.

See `docs/frontend-api-contract-matrix.md` for the route-by-route verified contract, `docs/frontend-feature-status.md` for current implementation status, `docs/frontend-implementation-roadmap.md` for planned phases and dependencies, and `docs/release-checklist.md` for CI and pre-deployment gates.
