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

`NEXT_PUBLIC_API_URL` in `.env.local` is the backend's public base URL.
`.env.example` contains a local development value. Local development defaults
to `http://localhost:8000`; production and other non-local builds require
`NEXT_PUBLIC_API_URL` to be set explicitly to an HTTPS API URL. Localhost URLs
are rejected outside `NODE_ENV=development` or `NODE_ENV=test`. The legacy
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
development fails at startup. The frontend sends Bearer JWTs in the
`Authorization` header and does not use cross-origin cookies, so CORS
credentials remain disabled.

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

The centralized client is `src/lib/api/client.ts`. It supports JSON `GET`, `POST`, `PUT`, `PATCH`, and `DELETE` requests, same-origin cookies, CSRF headers, empty responses, and a consistent `ApiError` with the HTTP status and API detail. It does not expose or store access tokens. Import the corresponding request/response interfaces from `src/types/`.

Example using a documented endpoint:

```ts
import { apiClient } from "@/lib/api/client";
import type { UserResponse } from "@/types/auth";

const profile = await apiClient.get<UserResponse>("/auth/me");
```

## Customer authentication

The frontend calls the API through the same-origin `/api/*` rewrite, configured with `NEXT_PUBLIC_API_URL` on the Next.js server. Login sets a 30-minute HttpOnly, SameSite=Lax access cookie; JavaScript never receives the JWT. `GET /auth/me` rehydrates the user and role from that cookie. The client obtains a signed double-submit CSRF cookie from `GET /auth/csrf` and sends it in `X-CSRF-Token` on every state-changing request. `POST /auth/logout` clears both cookies. There is no refresh-token rotation; an expired session requires signing in again. Cookies use `Secure` outside local development and on HTTPS.

## Local AI support chat

The authenticated chat widget is mounted in the shared application layout and calls the FastAPI `/api/chat` endpoint using the same-origin cookie session. Chat uses the local llama.cpp model configured by `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`, and the optional `LOCAL_LLM_API_KEY` in the backend environment. The browser never calls the local model directly. Product retrieval, authenticated order/cart context, and return-policy context come from existing backend services; the model cannot execute SQL or perform state-changing actions. If the local model is unavailable, chat returns a safe error and does not contact a remote provider. Apply the existing chat-table migration before enabling chat in a deployment.

## Current gaps and integration limits

- The catalog endpoint returns the full list and does not support server-side search, filters, sorting, or pagination.
- Product details currently have one optional image and no variants, reviews, seller storefront, or comparison.
- Wishlists, saved addresses, coupons, customer returns, tracking, and recommendations are not implemented in the frontend.
- Vendor order processing/analytics and admin refund/user/catalog-management screens are not implemented. Some related backend routes exist; see the verified matrix.
- The browser uses a same-origin API rewrite. Configure `NEXT_PUBLIC_API_URL` with the backend origin on the Next.js server and keep `CORS_ALLOWED_ORIGINS` as a comma-separated exact-origin allowlist for any direct cross-origin callers; credentials are enabled only with exact origins.
- Razorpay payment verification on the backend is authoritative. A browser checkout callback alone must not be treated as proof that an order is paid.
- The app applies nonce-based CSP and baseline security headers. Review the external CSP allowlist whenever a script, API, or media host is added.

See `docs/frontend-api-contract-matrix.md` for the route-by-route verified contract, `docs/frontend-feature-status.md` for current implementation status, and `docs/frontend-implementation-roadmap.md` for planned phases and dependencies.
