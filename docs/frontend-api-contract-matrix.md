# NexCart frontend API contract matrix

**Verified against:** routers included by `backend/app/main.py`, route modules, schemas and frontend API wrappers as of 2026-12-08. Paths are relative to the backend origin. Authentication is a Bearer access token unless marked public. This matrix lists implemented routes only; feature requests are not API contracts.

## Service, auth and catalog

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/` | Public | Health/info response. No frontend feature depends on it. |
| `GET` | `/health` | Public | Health response. |
| `POST` | `/auth/register` | Public | Implemented. Creates customer/vendor only; vendor begins pending. |
| `POST` | `/auth/login` | Public | Implemented. Returns access token; profile is fetched separately. |
| `GET` | `/auth/me` | Active authenticated user | Implemented; verifies session and returns user/role/status. |
| `GET` | `/products` | Public | Implemented. Returns full available product list; no query, filter, sort or pagination contract. |
| `GET` | `/products/{product_id}` | Public | Implemented. Returns product including nullable `image_url`. |
| `POST` | `/products/` | Admin or approved vendor | Implemented for vendor product creation. JSON fields: name, description, price, stock, category. Admin-created products are unassigned. |
| `GET` | `/products/my` | Admin or approved vendor | Implemented for vendor management and admin catalog display. |
| `PUT` | `/products/{product_id}` | Admin or owning approved vendor | Implemented for product fields; partial fields are accepted. |
| `DELETE` | `/products/{product_id}` | Admin or owning approved vendor | Implemented; image cleanup is queued/attempted when relevant. |
| `POST` | `/products/{product_id}/image` | Owning approved vendor | Implemented multipart upload; response includes product and nullable cleanup warning. |
| `DELETE` | `/products/{product_id}/image` | Owning approved vendor | Implemented; response includes product and nullable cleanup warning. |

## Vendor profile and admin image-cleanup operations

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `POST` | `/vendors/profile` | Vendor | Implemented. Creates one profile; approval is not required. |
| `GET` | `/vendors/profile/me` | Vendor | Implemented. Returns 404 until a profile exists. |
| `PUT` | `/vendors/profile/me` | Vendor | Implemented; accepts profile updates. |
| `GET` | `/products/image-cleanups?status=&limit=&offset=` | Admin | Implemented in admin dashboard. Page size 1–100; status is pending/processing/completed/failed. |
| `GET` | `/products/image-cleanups/{cleanup_job_id}` | Admin | Implemented in admin dashboard; includes requeue audit history. |
| `POST` | `/products/image-cleanups/retry` | Admin | Exists in backend but is not exposed in the current frontend UI/API wrapper. Processes one due batch. |
| `POST` | `/products/image-cleanups/{cleanup_job_id}/requeue` | Admin | Implemented in admin dashboard for exhausted jobs; bounded and audited by backend. |

## Customer cart, orders and payments

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/cart/` | Customer | Implemented. Returns/creates current server-side cart. |
| `POST` | `/cart/items` | Customer | Implemented. Body: positive `product_id`, positive `quantity`. |
| `PUT` | `/cart/items/{item_id}` | Customer | Implemented. Body: positive quantity. |
| `DELETE` | `/cart/items/{item_id}` | Customer | Implemented. Removes caller's item. |
| `DELETE` | `/cart/` | Customer | Backend route exists; current cart UI exposes clear-cart action. |
| `POST` | `/orders/` | Customer | Implemented. Creates order from cart and decrements stock; body has `shipping_address`. |
| `GET` | `/orders/my` | Customer | Implemented. Customer order history. |
| `GET` | `/orders/{order_id}` | Customer (owner only) | Implemented. Order details; non-owned orders return 404. |
| `POST` | `/orders/{order_id}/cancel` | Customer (owner only) | Implemented; pending, unpaid, no-provider-order conditions enforced by backend. |
| `POST` | `/payments/orders/{order_id}` | Customer (owner only) | Implemented. Creates/reuses Razorpay order; public test key ID is returned. |
| `POST` | `/payments/verify` | Customer (owner only) | Implemented. Backend verifies signature/provider payment, amount, INR currency and captured status. |
| `GET` | `/payments/refunds/my` | Customer | Backend route exists; no frontend service or screen currently consumes it. Returns refund records for caller's orders. |

## Vendor orders, administration and refunds

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/orders/vendor/my` | Approved vendor | Backend route exists; frontend currently has no vendor order UI/service. Read-only summaries contain only vendor's items. |
| `GET` | `/orders/admin/all` | Admin | Implemented in admin dashboard. |
| `PATCH` | `/orders/admin/{order_id}/status` | Admin | Implemented. Body status is processing/shipped/delivered/cancelled; transition/payment checks are authoritative on backend. |
| `GET` | `/admin/vendors` | Admin | Implemented; vendor approval queue and details. |
| `GET` | `/admin/vendors/{vendor_id}` | Admin | Exists; current frontend uses the list response and does not call this route directly. |
| `PATCH` | `/admin/vendors/{vendor_id}/approve` | Admin | Implemented. Vendor must have a profile. |
| `PATCH` | `/admin/vendors/{vendor_id}/reject` | Admin | Implemented. Vendor must have a profile. |
| `POST` | `/payments/admin/refunds/{order_id}` | Admin | Backend full-refund initiation and provider submission; no admin frontend integration. |
| `GET` | `/payments/admin/refunds/{refund_id}` | Admin | Backend refund details with audit history; no frontend integration. |
| `POST` | `/payments/admin/refunds/{refund_id}/refresh` | Admin | Backend provider status reconciliation; no frontend integration. |

## Existing contract limits and missing APIs

- No API is present for reviews/ratings, wishlist or multiple lists, product comparison, saved addresses, coupons/offers, categories/brands/campaigns, recommendations, recently viewed persistence, shipment tracking, notifications, customer return requests, or price alerts.
- No catalog query contract currently supports search, facets/filters, sorting or pagination.
- Vendor orders cannot be advanced by the vendor; only admin status update exists. There are no vendor analytics or return-management routes.
- Admin routes do not provide customer listing/deactivation, category/brand/campaign management, general product moderation, or generic audit-log access. Refund and image-cleanup audit data are feature-specific.
- Refund operations support one full INR refund per order, initiated by an admin. There is no customer refund request/eligibility endpoint, partial refund contract, return workflow or webhook endpoint.
- Product schemas have one optional image URL and no variant, brand, structured category or review model.
- Authentication has no refresh, server logout/revocation or cookie-session endpoint. Browser session storage is a frontend implementation detail and is not a backend cookie contract.
- `backend/app/main.py` currently permits localhost CORS origins only. Production origins need explicit configuration.

Do not call an absent route from the frontend or present local-only state as synchronized account data. Propose a backend/API/database change before implementing a feature that requires persistence or server-authoritative decisions.

## Phase 2 homepage and discovery integration

The homepage, catalog, product cards, product detail, and device-local wishlist use the existing typed frontend API wrappers for `GET /products` and `GET /products/{product_id}`. Public product fields consumed by discovery are `id`, `name`, `description`, `price`, `stock`, `category`, and nullable `image_url`. The API client uses the environment-configured `NEXT_PUBLIC_API_BASE_URL`; these public reads do not require authentication.

Catalog search, category selection, sorting, and pagination currently run in the browser over the full `GET /products` response. The query string supports the frontend's `q` and `category` navigation state, but those values are not sent as backend query parameters. This is a bounded implementation for the current API contract, not a scalable substitute for server-side discovery.

The following requested merchandising data is not present in the product schema or an API: original/list price and discount, ratings/reviews, sales/ranking signals, product creation dates, promotional campaigns, personalized recommendations, and structured category imagery. Accordingly, the homepage displays live catalog prices and stock only; it does not label products as deals, trending, bestsellers, new arrivals, or personalized recommendations. Its general discovery section is explicitly non-personalized.

Wishlist and recently viewed state store product IDs only in this browser's local storage. There is no wishlist or recently viewed API/database model, account synchronization, or multiple-list contract. The UI identifies this limitation and resolves saved IDs against the current public catalog. No backend route was added or inferred for Phase 2.
