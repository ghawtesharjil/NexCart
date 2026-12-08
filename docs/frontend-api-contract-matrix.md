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
| `GET` | `/products` | Public | Existing full-list response remains backward compatible. Discovery and ID lookups use the paginated catalog endpoint. |
| `GET` | `/products/catalog` | Public | Phase 3. Optional `q` (max 150 chars), `category` (max 100), `min_price`, `max_price`, `in_stock`, `sort`, `page` (1-based), `page_size` (1–100), and repeated `product_id` (1–500 IDs). Returns `{items,total,page,page_size,total_pages}`. Supports `catalog`, `relevance`, `price_asc`, `price_desc`, and `name_asc`; filters are applied before sorting and pagination. |
| `GET` | `/products/categories` | Public | Phase 3. Returns `{name,count}` summaries derived from publicly eligible product listings; not a managed category taxonomy. |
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

## Customer wishlists

All routes below require an active customer Bearer token and enforce list ownership. The tables are created by the manual migration `backend/migrations/2026_12_08_add_customer_wishlists.sql`; application startup intentionally does not create them.

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/wishlists/` | Customer | Lists the caller's wishlists; creates the default list on first access. Returns summaries and product IDs. |
| `POST` | `/wishlists/` | Customer | Creates a list; body `{name}`; returns `201`. Names are trimmed, 1–80 characters, and unique per customer case-insensitively. |
| `GET` | `/wishlists/{wishlist_id}?page=&page_size=` | Customer (owner only) | Returns paginated items, list summary, and public product details only when each listing is currently eligible. Unavailable saved IDs are represented without product details. Page size is 1–100. |
| `PATCH` | `/wishlists/{wishlist_id}` | Customer (owner only) | Renames a list; body `{name}`. |
| `DELETE` | `/wishlists/{wishlist_id}` | Customer (owner only) | Deletes a non-default list; returns `204`. The default list cannot be deleted. |
| `POST` | `/wishlists/{wishlist_id}/items` | Customer (owner only) | Adds `{product_id}`; idempotent for an item already in that list. Product must be publicly eligible. |
| `DELETE` | `/wishlists/{wishlist_id}/items/{product_id}` | Customer (owner only) | Removes the specified saved item; returns `204`. |
| `POST` | `/wishlists/{wishlist_id}/items/{product_id}/move` | Customer (owner only) | Moves an item to another owned list; body `{target_wishlist_id}`. Existing target duplicates are handled without duplication. |
| `POST` | `/wishlists/merge` | Customer | Merges `{product_ids}` into the default list. Returns accepted and unavailable IDs; duplicate IDs are deduplicated. The frontend keeps the guest record until this response confirms the merge. |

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

- No API is present for reviews/ratings, product comparison, saved addresses, coupons/offers, managed categories/brands/campaigns, recommendations, recently viewed persistence, shipment tracking, notifications, customer return requests, or price alerts. Persistent customer wishlists and multiple lists were added in Phase 5.
- Catalog filtering currently supports free-text search, exact category, price range, stock availability, sorting, pagination, and batches of product IDs. Faceted counts, structured taxonomy, and merchandising/ranking signals remain unavailable.
- Vendor orders cannot be advanced by the vendor; only admin status update exists. There are no vendor analytics or return-management routes.
- Admin routes do not provide customer listing/deactivation, category/brand/campaign management, general product moderation, or generic audit-log access. Refund and image-cleanup audit data are feature-specific.
- Refund operations support one full INR refund per order, initiated by an admin. There is no customer refund request/eligibility endpoint, partial refund contract, return workflow or webhook endpoint.
- Product schemas have one optional image URL and no variant, brand, structured category or review model.
- Authentication has no refresh, server logout/revocation or cookie-session endpoint. Browser session storage is a frontend implementation detail and is not a backend cookie contract.
- `backend/app/main.py` currently permits localhost CORS origins only. Production origins need explicit configuration.

Do not call an absent route from the frontend or present local-only state as synchronized account data. Propose a backend/API/database change before implementing a feature that requires persistence or server-authoritative decisions.

## Phase 2 homepage and Phase 3 catalog integration

The homepage, catalog, product cards, product detail, and device-local wishlist use typed frontend wrappers for `GET /products/catalog`, `GET /products/categories`, and `GET /products/{product_id}`. `GET /products` remains available for compatibility but is no longer used by discovery UI. Public product fields consumed by discovery are `id`, `name`, `description`, `price`, `stock`, `category`, and nullable `image_url`. The API client uses the environment-configured `NEXT_PUBLIC_API_BASE_URL`; these public reads do not require authentication.

Catalog search, category selection, price and stock filters, sorting, and pagination are URL-shareable and run server-side through `GET /products/catalog`. Search matches product name, category, and description; literal `%`, `_`, and backslash characters are escaped. Public visibility follows the existing active/approved-vendor eligibility query. The categories endpoint derives category counts from those same eligible listings. Product ID filters support efficient resolution of local wishlist and browsing-history IDs without downloading the full list.

The following requested merchandising data is not present in the product schema or an API: original/list price and discount, ratings/reviews, sales/ranking signals, product creation dates, promotional campaigns, personalized recommendations, and structured category imagery. Accordingly, the homepage displays live catalog prices and stock only; it does not label products as deals, trending, bestsellers, new arrivals, or personalized recommendations. Its general discovery section is explicitly non-personalized.

Wishlist and recently viewed state store product IDs only in this browser's local storage. There is no wishlist or recently viewed API/database model, account synchronization, or multiple-list contract. The UI identifies this limitation and resolves saved IDs against the current public catalog. No backend route was added or inferred for Phase 2.

Phase 3 adds the two documented catalog routes and response schemas only. It does not add a category table, migration, ratings, discounts, brands, facets, or personalization data.

## Phase 4 product detail integration

The product detail page reads `GET /products/{product_id}` and uses the existing `GET /products/catalog` with an exact category, `page=1`, `page_size=8`, and catalog sort to find other listings. Both reads are public and use the established active/approved-vendor visibility rules. `GET /products/{product_id}` supplies `id`, `name`, nullable `description`, `price`, `stock`, `category`, nullable `vendor_id`, and nullable `image_url`; the frontend accepts a numeric price or decimal string. The API's private Cloudinary `image_public_id` is not exposed or used by the page.

Add to cart delegates to the existing authenticated customer cart operation; Buy Now uses that same mutation and enters the existing checkout route only on success. Wishlist and recently viewed behavior continue to persist product IDs in browser-local storage. No endpoint, database model, migration, or backend route was added for this phase.

Missing contracts remain for public seller profiles, multiple product images, variants, original/list prices and discounts, ratings/reviews, structured comparison attributes, delivery estimates/pincode checks, recommendations, and customer return requests. A product not found by the API becomes the route's custom not-found UI. Since the dynamic lookup runs beneath Suspense, Next.js streams the response as HTTP 200 with a `noindex` directive; the backend still returns HTTP 404 for the missing product.

## Phase 5 persistent wishlist integration

The frontend consumes the customer-only routes in the [Customer wishlists](#customer-wishlists) table through `frontend/src/lib/api/wishlists.ts`. List details are paginated and contain `items` with `product_id`, `created_at`, nullable `product`, and `is_available`. Product details are subject to the same current public-eligibility rules as catalog reads. The list summary includes `id`, `name`, `is_default`, `item_count`, `product_ids`, and timestamps.

Guest-to-account merge accepts 1–500 positive strict integer IDs. The response includes the resulting default `wishlist`, `accepted_product_ids`, and `unavailable_product_ids`. The frontend binds the pending guest IDs to the customer ID observed at sync time, retains them on failure, and does not send a pending merge belonging to a different customer.

Database rollout is manual: apply the forward SQL migration before serving these routes. The app excludes wishlist tables from startup `create_all`; no automatic schema creation or real-database migration was performed as part of frontend verification. Recently viewed synchronization remains unsupported and device-local.
