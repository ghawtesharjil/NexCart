# Sarvify frontend API contract matrix

**Verified against:** routers included by `backend/app/main.py`, route modules, schemas and frontend API wrappers. Browser requests use the same-origin `/api/*` Next.js rewrite. Authentication is a short-lived HttpOnly session cookie unless marked public; state-changing requests require the signed double-submit CSRF cookie in `X-CSRF-Token`. This matrix lists implemented routes only; feature requests are not API contracts.

## Service, auth and catalog

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/` | Public | Health/info response. No frontend feature depends on it. |
| `GET` | `/health` | Public | Liveness only; returns 200 while the process serves requests and does not check dependencies. |
| `GET` | `/ready` | Public | Readiness probe; returns 200 when PostgreSQL answers `SELECT 1`, or a safe 503 when unavailable. |
| `POST` | `/auth/register` | Public | Implemented. Creates customer/vendor only; vendor begins pending. |
| `GET` | `/auth/csrf` | Public | Issues the signed CSRF cookie used by state-changing requests. |
| `POST` | `/auth/login` | Public + CSRF | Sets the HttpOnly access cookie and returns the user profile; no token is returned in JSON. |
| `GET` | `/auth/me` | Active authenticated user | Implemented; verifies session and returns user/role/status. |
| `POST` | `/auth/logout` | Public + CSRF | Clears the access and CSRF cookies; access sessions expire after 30 minutes and are not refreshable. |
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

## Shopping chat

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `POST` | `/api/chat` | Active authenticated user | Implemented. Accepts chat messages; grounded mode uses FastEmbed and `product_knowledge`, while assistant mode returns a session ID and product context. Rate limited; honor `Retry-After` on `429`. |
| `GET` | `/api/chat/history/{session_id}` | Session owner | Implemented. Returns the authenticated caller's stored chat history; another user's session is forbidden. |

## Vendor profile and admin image-cleanup operations

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `POST` | `/vendors/profile` | Vendor | Implemented. Creates one profile; approval is not required. |
| `GET` | `/vendors/profile/me` | Vendor | Implemented. Returns 404 until a profile exists. |
| `PUT` | `/vendors/profile/me` | Vendor | Implemented; accepts profile updates. |
| `GET` | `/products/image-cleanups?status=&limit=&offset=` | Admin | Implemented in admin dashboard. Page size 1–100; status is pending/processing/completed/failed. |
| `GET` | `/products/image-cleanups/{cleanup_job_id}` | Admin | Implemented in admin dashboard; includes requeue audit history. |
| `POST` | `/products/image-cleanups/retry` | Admin | Implemented in the image-cleanup section; processes one bounded batch of due jobs and reports per-result counts. |
| `POST` | `/products/image-cleanups/{cleanup_job_id}/requeue` | Admin | Implemented in admin dashboard for exhausted jobs; bounded and audited by backend. |

## Customer wishlists

All routes below require an active customer cookie session and enforce list ownership. Mutating requests also require a valid CSRF header. The tables are created by the manual migration `backend/migrations/2026_12_08_add_customer_wishlists.sql`; application startup intentionally does not create them.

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

## Phase 6 customer reviews, offers, returns and notifications

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/products/{product_id}/reviews?page=&page_size=` | Public | Implemented. Paginated `{items,average_rating,total,page,page_size,total_pages}`. Review items include `rating`, `body`, `verified_purchase`, and timestamps. |
| `GET` | `/reviews/my?product_id=` | Active customer | Implemented. Returns the caller's review or `null`; review ownership is enforced. |
| `POST` | `/reviews` | Active customer | Implemented. Body `{product_id,rating,body}`. Backend enforces one review per customer/product and a delivered purchase. |
| `PATCH` | `/reviews/{review_id}` | Active customer (author only) | Implemented. Body may update `rating` and/or `body`. |
| `DELETE` | `/reviews/{review_id}` | Active customer (author only) | Implemented; returns `204`. |
| `POST` | `/coupons/validate` | Active customer | Implemented at checkout. Body `{code}`; checks current cart subtotal, coupon period, minimum, global and per-customer limits. Returns `{code,subtotal_amount,discount_amount,total_amount}`. Validation is a preview; order creation revalidates and reserves quota. |
| `POST` | `/returns/` | Active customer (order owner) | Implemented. Body `{order_id,reason,details}`. Only paid/delivered orders within seven calendar days of delivery are eligible; a new request is allowed after rejection while the order remains eligible. |
| `GET` | `/returns/my` | Active customer | Implemented. Lists only the caller's return requests. |
| `GET` | `/orders/{order_id}/tracking` | Active customer (order owner) | Implemented. Returns current status, `delivered_at`, and internal status-transition events; no carrier events or delivery estimates. |
| `GET` | `/notifications/my?limit=&before_id=` | Active customer | Implemented. Returns `{items,unread_count,next_cursor}` for in-app notifications. |
| `PATCH` | `/notifications/{notification_id}/read` | Active customer (owner only) | Implemented; marks one notification read. |
| `POST` | `/notifications/read-all` | Active customer | Implemented; returns `204`. |
| `GET` | `/admin/coupons?limit=` | Admin | Implemented. Returns up to 100 coupons by default, including separate `redemption_count` (captured/paid) and `reservation_count` (pending orders) values. |
| `POST` | `/admin/coupons` | Admin | Implemented. Creates an admin-managed fixed INR or percentage coupon with timezone-aware validity, minimum subtotal and redemption limits. |
| `PUT` | `/admin/coupons/{coupon_id}` | Admin | Implemented. Updates coupon rules. |
| `PATCH` | `/admin/coupons/{coupon_id}/active` | Admin | Implemented. Body `{is_active}`. |
| `GET` | `/returns/admin/all` | Admin | Implemented. Lists return requests for review. |
| `PATCH` | `/returns/admin/{request_id}` | Admin | Implemented. Body `{decision:"approve"}` or `{decision:"reject",rejection_reason}`. Approval initiates the existing full-order Razorpay refund workflow. |
| `POST` | `/returns/admin/{request_id}/refund/refresh` | Admin | Implemented. Reconciles an eligible return's refund with Razorpay; provider failures are surfaced and can be retried/reconciled. |
| `GET` | `/payments/refunds/my` | Active customer | Implemented in the frontend API wrapper for customer refund history; return details also expose the associated refund status. |

## Customer cart, orders and payments

| Method | Path | Access | Frontend status / contract notes |
|---|---|---|---|
| `GET` | `/cart/` | Customer | Implemented. Returns/creates current server-side cart. |
| `POST` | `/cart/items` | Customer | Implemented. Body: positive `product_id`, positive `quantity`. |
| `PUT` | `/cart/items/{item_id}` | Customer | Implemented. Body: positive quantity. |
| `DELETE` | `/cart/items/{item_id}` | Customer | Implemented. Removes caller's item. |
| `DELETE` | `/cart/` | Customer | Backend route exists; current cart UI exposes clear-cart action. |
| `POST` | `/orders/` | Customer | Implemented. Creates order from cart and decrements stock; body has `shipping_address` and optional `coupon_code`. Coupon rules are revalidated and subtotal/discount/coupon code are stored on the order. |
| `GET` | `/orders/my` | Customer | Implemented. Customer order history. |
| `GET` | `/orders/{order_id}` | Customer (owner only) | Implemented. Order details; non-owned orders return 404. |
| `GET` | `/orders/{order_id}/tracking` | Customer (owner only) | Implemented; see the Phase 6 customer contract table. |
| `POST` | `/orders/{order_id}/cancel` | Customer (owner only) | Implemented; pending, unpaid, no-provider-order conditions enforced by backend. |
| `POST` | `/payments/orders/{order_id}` | Customer (owner only) | Implemented. Creates/reuses Razorpay order; public test key ID is returned. |
| `POST` | `/payments/verify` | Customer (owner only) | Implemented. Backend verifies signature/provider payment, amount, INR currency and captured status. |
| `POST` | `/payments/webhooks/razorpay` | Razorpay signature | Implemented. Verifies the configured webhook signature, deduplicates event receipts, reconciles supported provider events, and marks ambiguous cases for manual review. |
| `GET` | `/payments/refunds/my` | Customer | Frontend wrapper available; returns refund records for caller's orders. |

Order responses additionally include `subtotal_amount`, `discount_amount`,
`coupon_code`, `delivered_at`, and `customer_can_request_return`. The return
eligibility flag is backend-calculated and the API rechecks eligibility when a
request is submitted.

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

- No API is present for product comparison, saved addresses, managed categories/brands/campaigns, personalized recommendations, recently viewed persistence, carrier shipment tracking, partial returns/refunds, or price alerts. Phase 6 adds verified-purchase reviews, coupon rules, internal order status history, full-order customer return requests and in-app notifications.
- Catalog filtering currently supports free-text search, exact category, price range, stock availability, sorting, pagination, and batches of product IDs. Faceted counts, structured taxonomy, and merchandising/ranking signals remain unavailable.
- Vendor orders cannot be advanced by the vendor; only admin status update exists. There are no vendor analytics or return-management routes.
- Admin routes do not provide customer listing/deactivation, category/brand/campaign management, general product moderation, or generic audit-log access. Refund and image-cleanup audit data are feature-specific.
- Refund operations support one full INR refund per order. Phase 6 return approval invokes that existing flow; partial refunds remain unavailable. Signed Razorpay webhooks and a stale-order reconciliation script are implemented.
- Product schemas have one optional image URL and no variant, brand, or structured category model. Phase 6 adds a separate verified-purchase review model.
- Authentication uses HttpOnly cookie sessions and CSRF protection; there is no refresh-token rotation or early server-side revocation. Browser bearer tokens and `sessionStorage` are not used.
- CORS credentials require explicit exact origins through `CORS_ALLOWED_ORIGINS`; the browser normally uses the same-origin Next.js rewrite.

Do not call an absent route from the frontend or present local-only state as synchronized account data. Propose a backend/API/database change before implementing a feature that requires persistence or server-authoritative decisions.

## Phase 2 homepage and Phase 3 catalog integration

The homepage, catalog, product cards, product detail, and wishlist use typed frontend wrappers for `GET /products/catalog`, `GET /products/categories`, and `GET /products/{product_id}`. `GET /products` remains available for compatibility but is no longer used by discovery UI. Public product fields consumed by discovery are `id`, `name`, `description`, `price`, `stock`, `category`, and nullable `image_url`. The API client uses the same-origin `/api` path, which Next.js rewrites to the server-configured `NEXT_PUBLIC_API_URL`; these public reads do not require authentication.

Catalog search, category selection, price and stock filters, sorting, and pagination are URL-shareable and run server-side through `GET /products/catalog`. Search matches product name, category, and description; literal `%`, `_`, and backslash characters are escaped. Public visibility follows the existing active/approved-vendor eligibility query. The categories endpoint derives category counts from those same eligible listings. Product ID filters support efficient resolution of local wishlist and browsing-history IDs without downloading the full list.

The following requested merchandising data is not present in the product schema or an API: original/list price and discount, ratings/reviews, sales/ranking signals, product creation dates, promotional campaigns, personalized recommendations, and structured category imagery. Accordingly, the homepage displays live catalog prices and stock only; it does not label products as deals, trending, bestsellers, new arrivals, or personalized recommendations. Its general discovery section is explicitly non-personalized.

Recently viewed state stores product IDs only in this browser's local storage. Persistent account-owned wishlists are available through the customer routes above; wishlist items resolve against the current public catalog. Recently viewed synchronization remains unsupported.

Phase 3 adds the two documented catalog routes and response schemas only. It does not add a category table, migration, ratings, discounts, brands, facets, or personalization data.

## Phase 4 product detail integration

The product detail page reads `GET /products/{product_id}` and uses the existing `GET /products/catalog` with an exact category, `page=1`, `page_size=8`, and catalog sort to find other listings. Both reads are public and use the established active/approved-vendor visibility rules. `GET /products/{product_id}` supplies `id`, `name`, nullable `description`, `price`, `stock`, `category`, nullable `vendor_id`, and nullable `image_url`; the frontend accepts a numeric price or decimal string. The API's private Cloudinary `image_public_id` is not exposed or used by the page.

Add to cart delegates to the existing authenticated customer cart operation; Buy Now uses that same mutation and enters the existing checkout route only on success. Wishlist and recently viewed behavior continue to persist product IDs in browser-local storage. No endpoint, database model, migration, or backend route was added for this phase.

Missing contracts remain for public seller profiles, multiple product images, variants, original/list prices and discounts, structured comparison attributes, delivery estimates/pincode checks, and recommendations. Reviews and customer returns are documented in the Phase 6 table. A product not found by the API becomes the route's custom not-found UI. Since the dynamic lookup runs beneath Suspense, Next.js streams the response as HTTP 200 with a `noindex` directive; the backend still returns HTTP 404 for the missing product.

## Phase 5 persistent wishlist integration

The frontend consumes the customer-only routes in the [Customer wishlists](#customer-wishlists) table through `frontend/src/lib/api/wishlists.ts`. List details are paginated and contain `items` with `product_id`, `created_at`, nullable `product`, and `is_available`. Product details are subject to the same current public-eligibility rules as catalog reads. The list summary includes `id`, `name`, `is_default`, `item_count`, `product_ids`, and timestamps.

Guest-to-account merge accepts 1–500 positive strict integer IDs. The response includes the resulting default `wishlist`, `accepted_product_ids`, and `unavailable_product_ids`. The frontend binds the pending guest IDs to the customer ID observed at sync time, retains them on failure, and does not send a pending merge belonging to a different customer.

Database rollout is manual: apply the forward SQL migration before serving these routes. The app excludes wishlist tables from startup `create_all`; no automatic schema creation or real-database migration was performed as part of frontend verification. Recently viewed synchronization remains unsupported and device-local.

## Phase 6 database rollout

Phase 6 adds order subtotal/discount/coupon/delivery columns and tables for
reviews, coupons/redemptions, order status events, customer notifications and
return requests. The forward migration is
`backend/migrations/2026_12_08_add_phase6_customer_commerce.sql`; startup
`create_all` deliberately excludes these tables. It does not depend on the
Phase 5 wishlist tables or migration
`backend/migrations/2026_12_08_add_customer_wishlists.sql`.

The repository has no Alembic configuration, migration runner or schema
version ledger. The local `marketnest_db` development database has the Phase 5
wishlist tables and selected Phase 6 schema repairs; a read-only check
confirmed `orders.delivery_fee`, `coupon_redemptions.status`, and
`ck_orders_subtotal_discount_nonnegative`. This is not evidence that a
deployment database is migrated. Before enabling these APIs in any other
environment, take and verify a database backup, inspect the schema, review the
SQL, and use an operator-controlled PostgreSQL connection string from the
environment/secret manager. The migration command for an environment that
still requires the Phase 6 migration is:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --single-transaction --file "backend\migrations\2026_12_08_add_phase6_customer_commerce.sql"
```

`MIGRATION_DATABASE_URL` must be a PostgreSQL connection string accepted by
`psql`; do not print or commit it. The SQL backfills only the newly added
`orders.subtotal_amount` column from the existing order total. It does not
change existing order totals or statuses, and does not fabricate delivery
dates or historical status events. Verify the resulting schema and row counts
before deploying the new application code. The rollback script drops Phase 6
data and must not be used without explicit approval and a recovery plan.

Coupon quota is reserved in the same transaction as order creation and counts
against both global and per-customer limits. The reservation becomes a
redemption only after captured payment is verified. A cancellable unpaid order
releases its reservation; an order with a Razorpay order retains the reservation
while payment may still complete. Pending provider orders can retain a quota
slot until reconciled.
Coupon admin responses report reservations separately from paid redemptions.
Rejected return requests remain in history, while a partial unique constraint
allows a replacement request during the remaining eligibility window.
