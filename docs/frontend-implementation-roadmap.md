# Sarvify frontend implementation roadmap

**Audit snapshot:** 2026-12-15, refreshed after UAT-16 and local schema verification
**Scope:** Existing repository and registered FastAPI routes; no planned API is treated as implemented.

## Existing files and architecture

- `frontend/src/app/` is the Next.js App Router. Existing routes cover home, about, login, registration, account, product list/detail, cart, checkout, customer orders/returns, vendor onboarding/profile/products/dashboard, and admin.
- `frontend/src/components/` contains auth/cart/order providers and domain UI, shared layout, product, checkout, vendor and admin components. `frontend/src/components/ui/` provides button, card, container, input, loading, empty and error patterns.
- `frontend/src/lib/api/` centralizes typed HTTP requests and endpoint wrappers. `frontend/src/types/` mirrors the current auth, product, cart, order, vendor, payment and admin contracts.
- `frontend/src/app/globals.css` defines Tailwind v4 theme tokens. `frontend/next.config.ts` allows Cloudinary-hosted product images.
- `backend/app/main.py` registers auth, product, vendor, admin, cart, order, payment/refund, returns, wishlist, notification, review, coupon and chat routers. `backend/app/models.py` contains their persistence models and the product-knowledge index. Pydantic contracts live in `backend/app/schemas.py`.
- SQLAlchemy `create_all` runs at application startup but deliberately excludes feature tables managed by manual migrations, including product embeddings/knowledge, image cleanup, wishlists, Phase 6 commerce, chat, and Razorpay webhook receipts. Verify each deployment database before enabling those features.
- Backend tests cover product images/cleanup, auth/CSRF, refunds, wishlists, Phase 6 commerce, chat, checkout, and mocked Razorpay payment/webhook regression cases. Frontend `npm test` runs Node tests and Vitest; lint and TypeScript checks are separate.

## Audit findings

The codebase includes customer authentication, catalog/product details, cart, order and return flows, Razorpay checkout/verification/webhooks/reconciliation, shopping chat, vendor onboarding/product management, and admin operations. The feature-status and API-matrix documents are the current summaries; this roadmap's milestone entries preserve historical delivery notes.

The public catalog supports server-side search, filters, sorting and pagination. Product data has one optional image URL and no variants, brands or managed category entities. Existing order fulfillment updates are admin-only. Refund APIs exist; admin refund review is not integrated in the frontend.

## Recommended implementation order

| Phase | Scope | Dependencies / exit criteria |
|---|---|---|
| 1. Shared app frame and design system | Global responsive shell, navigation, footer, tokens, skip link and shared primitives. **Implemented in this milestone.** | Keep existing auth/cart/order providers and all route behavior; verify lint and production build. |
| 2. Homepage and initial discovery | **Implemented in milestone 2.** Responsive homepage sections, manual carousel, live categories/catalog, local wishlist/recent views, product cards, and loading/empty/error/retry states. | Uses live product data and avoids unsupported deals, ratings, ranking, campaign or personalization claims. |
| 3. Advanced catalog search and browsing | **Implemented in milestone 3.** Server-side search, category/price/stock filters, sorting, URL-shareable pagination, derived category counts, accessible suggestions, and efficient product-ID resolution. | Adds public `/products/catalog` and `/products/categories`; legacy `/products` is retained unchanged. Category names remain free-form strings; no taxonomy, facets, brand or merchandising fields are introduced. |
| 4. Product detail experience | **Implemented for the current API contract.** Server-rendered product details, accessible single-image zoom, product metadata, category-based related listings, local wishlist/recent history, and existing cart/checkout actions. | Existing product has one optional `image_url`, price, stock and free-form category. Seller profiles, galleries, variants, brands and structured categories still require API/data contracts. |
| 5. Customer shopping continuity | **Phase 5 implements customer-owned persistent wishlists, multiple lists, and guarded guest-to-account merge.** Recently viewed remains device-local; profile editing/addresses, comparison, and personalized recommendations remain incomplete. | The wishlist API and manual database migration are implemented. Address, comparison, and recommendation features still require their own contracts and data models. |
| 6. Reviews, offers, returns and notifications | **Implemented in milestone 6.** Verified-purchase reviews, coupon validation and checkout application, customer return requests, order status timelines, in-app notifications, admin coupon management, and admin return/refund reconciliation. | Uses additive Phase 6 migration and existing full-order Razorpay refund flow. Local `marketnest_db` schema checks now confirm selected Phase 6 columns/constraints; each deployment database still requires independent inspection and migration. |
| 7. Full application regression testing | **Automated regression coverage is present; live provider and authenticated deployment workflows remain environment-specific.** | Backend tests mostly use isolated SQLite/mocks. They do not prove a target PostgreSQL schema or live Razorpay transaction. |
| 8. Vendor operations | Vendor order processing, return handling, analytics and complete storefront profile. | `/orders/vendor/my` is read-only and has no customer/address details; vendor profile provides business identity/contact only. Requires vendor fulfillment/returns APIs and aggregation/reporting APIs. |
| 9. Admin governance | Refund UI, user/account management, catalog moderation, categories/brands/campaigns, audit views and permissioned operations. | Vendor approval, orders/status changes and image-cleanup operations exist. Most requested admin-management APIs do not. Refund audit is persisted, but generic admin audit/user/catalog APIs are absent. |
| 10. AI capabilities | **Local shopping assistant and grounded product/policy chat are implemented.** | llama.cpp serves assistant mode; FastEmbed retrieves from `product_knowledge`. Semantic product search remains feature-flagged and disabled by default. Visual search, review summaries, fashion/outfit suggestions and price alerts remain unimplemented. |

## Risks and dependencies

- **API capability and scale:** Phase 3 adds server-side filtering and bounded pages, but catalog query performance still depends on database indexes and realistic production load. Categories are derived from free-form product strings and do not provide managed taxonomy or faceted counts.
- **Auth storage:** The provider uses a 30-minute HttpOnly cookie session, a signed double-submit CSRF cookie/header, and a cookie-clearing logout endpoint. There is no refresh-token rotation or server-side revocation before expiry. Keep the same-origin API rewrite and strict CSP/header allowlists aligned with deployment configuration.
- **Deployment/CORS:** Backend CORS requires exact configured origins outside local development. Keep `CORS_ALLOWED_ORIGINS` aligned with each deployment; same-origin Next.js rewrites are the normal browser path.
- **Payments/refunds:** Razorpay payment verification is server-authoritative; signed webhooks and a reconciliation script also handle provider state. There is no request idempotency key. Refund APIs implement full refunds with persisted status/audit; admin refund UI, partial refunds, and carrier tracking are not available.
- **Phase 6 rollout:** Selected local schema checks confirm `orders.delivery_fee`, `coupon_redemptions.status`, and `ck_orders_subtotal_discount_nonnegative`. This does not establish that any remote database is migrated. Inspect and migrate each target environment independently; do not infer completion from table names or blindly rerun `CREATE TABLE IF NOT EXISTS`.
- **Schema rollout:** Plan additive migrations, backup and rollback for new models. Do not rely on `create_all` as a production migration strategy.
- **Catalog trust and moderation:** Vendors can create/update their own listing; the current admin catalog view is not a moderation workflow. Product status, brand/category taxonomy and review state are not modeled.
- **Operational completeness:** Configure `NEXT_PUBLIC_API_URL` for the Next.js server per environment. Never expose backend secrets to browser code.

## Testing strategy

1. For each frontend phase, run `npm run lint`, `npx tsc --noEmit`, and `npm run build` from `frontend/`.
2. Run the existing Node/Vitest frontend suites and add focused tests for new behavior; use browser smoke checks for keyboard/mobile navigation and permission-gated flows.
3. Use backend contract tests or OpenAPI inspection to verify every request/response and role guard. Keep API integration tests separate from visual/presentation checks.
4. Exercise customer, pending/approved vendor, and admin journeys in a browser with the API configured; use Razorpay test credentials only in the backend environment.
5. Add accessibility checks for keyboard focus/order, landmarks, labels, contrast, reduced motion and responsive layouts at supported breakpoints.
6. Before a production release, validate the deployed CORS origin, database migrations, secret handling, payment reconciliation/monitoring, and failure recovery.

## Milestone 1 delivered

- Moved the existing site header/footer into the root App Router layout so all current routes share one frame.
- Added a keyboard-visible skip link, focus ring token, responsive shared header and a footer with current destinations only.
- Removed route-level duplicate header/footer rendering without changing each page's existing main content or provider composition.
- No new backend endpoint or database change was required.

## Milestone 2 delivered: homepage and product discovery

### Files created

- `frontend/src/app/wishlist/page.tsx`
- `frontend/src/components/home/homepage-experience.tsx`
- `frontend/src/components/home/homepage-hero.tsx`
- `frontend/src/components/home/product-section.tsx`
- `frontend/src/components/products/product-grid.tsx`
- `frontend/src/components/products/product-preferences-provider.tsx`
- `frontend/src/components/products/product-wishlist-button.tsx`
- `frontend/src/components/products/wishlist-page-content.tsx`

### Files modified

- `frontend/src/app/layout.tsx` (keeps the existing shared shell; adds the product-preferences provider)
- `frontend/src/app/page.tsx`
- `frontend/src/app/products/page.tsx`
- `frontend/src/components/products/product-card.tsx`
- `frontend/src/components/products/product-catalog.tsx`
- `frontend/src/components/products/product-details.tsx`
- `frontend/src/components/products/product-image.tsx`
- This roadmap, the API contract matrix, and the feature status.

### Implementation and reuse

- The homepage uses a manual, keyboard-operable hero carousel; dynamic categories; real catalog highlights; conditional fashion/electronics collections; non-personalized discovery; device-local recently viewed products; seller-registration/catalog banners; and trust statements limited to verified platform behavior.
- The reusable product card shows current API price and stock, optional image with fallback/loading treatment, product detail links, existing add-to-cart behavior, and a working device-local wishlist action. The existing header, footer, root layout, skip link, focus styles, API client, image component, and UI primitives remain shared rather than duplicated.
- Catalog search, category filtering, sorting and pagination operate client-side over the existing full catalog response. Category/search links seed the catalog via `category` and `q` query values.
- Wishlist and browsing history persist only product IDs in browser local storage. They are explicitly not account-synchronized. Storage and catalog errors are surfaced with retry affordances where applicable.
- `/products` and `/products/{product_id}` are the only catalog endpoints consumed. No backend route or database change was introduced.
- Original prices, discounts, ratings, sales rank, new-arrival dates, campaigns, personalized recommendations, delivery guarantees and customer return promises are not available in the verified contracts. The homepage avoids presenting unsupported deals, ratings, rankings or personalization. See the [API contract matrix](./frontend-api-contract-matrix.md).

### Verification and remaining issues

- `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass.
- Production-browser smoke checks confirmed one shared header, one footer, one main landmark, carousel arrow-key and pointer navigation, the wishlist empty state, and no horizontal overflow at a 360 CSS-pixel viewport. Catalog loading/error/retry states render.
- The local backend at `127.0.0.1:8000` is unavailable, so live catalog integration, real product-card navigation, and product-image loading could not be exercised. The browser displayed the intended catalog connection error; no product data was fabricated for the check.
- At this milestone there was no frontend automated test runner; Node/Vitest tests were added later.
- Phase 3 replaces the original client-side full-catalog discovery with bounded server-side queries; verify query plans and indexes under representative production load before scaling.

## Milestone 3 delivered: server-side catalog and search

### Files created

- `backend/tests/test_product_catalog_routes.py`
- `frontend/src/components/products/product-catalog-filters.tsx`
- `frontend/src/components/products/product-search-box.tsx`
- `frontend/src/lib/product-catalog-state.ts`

### Files modified

- Backend: `backend/app/routes/products.py`, `backend/app/schemas.py`
- Frontend: `frontend/src/app/cart/page.tsx`, `frontend/src/app/products/page.tsx`, `frontend/src/components/home/homepage-experience.tsx`, `frontend/src/components/layout/site-header.tsx`, `frontend/src/components/orders/reorder-order-button.tsx`, `frontend/src/components/products/product-catalog.tsx`, `frontend/src/components/products/wishlist-page-content.tsx`, `frontend/src/components/ui/button.tsx`, `frontend/src/lib/api/endpoints.ts`, `frontend/src/lib/api/products.ts`, `frontend/src/types/product.ts`
- Documentation: this roadmap, the API contract matrix, and the feature status.

### Implementation and verification

- Added public, typed `/products/catalog` and `/products/categories` contracts. Existing `GET /products` is unchanged. The new catalog endpoint uses the established public-product eligibility query, escaped literal search, server-side filters and stable sorting/pagination. No database migration or new model was needed.
- Added catalog-backed header suggestions with keyboard support, URL parsing/building for shareable filters and pages, responsive desktop/mobile filters, active filter removal, pagination, and explicit loading/error/empty states.
- Migrated homepage/category sections and local wishlist/recent-history/cart/reorder lookup paths to bounded catalog requests or ID filters.
- `backend\\.venv\\Scripts\\python.exe -m unittest discover -s tests -v`: 65 tests passed.
- `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass.
- Live `/products/catalog` and `/products/categories` checks returned the documented contracts, including literal percent search. Browser smoke checks confirmed the shared header/footer render once, category and product navigation, keyboard/pointer search suggestions, mobile filter open/Escape close, zero page errors, and no horizontal overflow at a 360px viewport.
- Missing data/contracts remain as documented: managed taxonomy/facets, ratings/reviews, original prices/discounts, brand/variant data, recommendations, and server-persisted wishlist or browsing history.

## Milestone 4 delivered: product detail experience

### Files created

- `frontend/src/lib/product-detail-page-data.ts`
- `frontend/src/app/products/[productId]/not-found.tsx`
- `frontend/src/components/products/product-image-gallery.tsx`
- `frontend/src/components/products/related-products.tsx`

### Files modified

- `frontend/src/app/products/[productId]/page.tsx`
- `frontend/src/components/cart/add-to-cart-button.tsx`
- `frontend/src/components/products/product-details.tsx`
- `frontend/src/components/products/product-image.tsx`
- `frontend/src/lib/api/products.ts`
- `frontend/src/lib/format-product-price.ts`
- `frontend/src/types/product.ts`
- `frontend/src/app/layout.tsx` (disables font preloading to prevent observed unused-preload warnings)
- This roadmap, the API contract matrix, and the feature status.

### Implementation and API boundaries

- The route fetches the public product contract once per request and renders the actual name, description, price, category, stock, nullable image, and seller eligibility context. Product metadata and JSON-LD contain only fields supported by this contract; canonical/absolute URLs are emitted only when `NEXT_PUBLIC_SITE_URL` is configured.
- The gallery provides an image fallback, accessible enlarged-image dialog, Escape/close-button behavior, and focus restoration. The current schema contains one image, so multiple-image thumbnails are not presented as available.
- Category matches use `GET /products/catalog`; the current product is excluded and no personalized ranking is claimed. Empty related results are omitted.
- Wishlist and recently viewed behavior reuse the existing device-local product preferences, storing product IDs only. They are not account-synchronized.
- Add to cart uses the existing authenticated cart mutation. Buy now navigates to the existing checkout only after that mutation succeeds. No cart, order, payment or backend route was changed.
- The public product response includes a `vendor_id` but no public seller profile/name; the UI identifies the listing as coming from an active, approved seller without exposing the ID.
- Missing product data renders the custom not-found UI. Because the route resolves product data inside a Suspense boundary, Next.js streams this response with HTTP 200 and adds `noindex`; this is the documented streaming behavior of `notFound()`, not an API 404 mismatch.

### Verification and remaining issues

- `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass; the backend suite passes all 65 tests. No backend code or database schema was changed.
- Against the live local API, `/products/13` renders its actual title, price, stock and Cloudinary image; `/products/15` renders the accessible missing-image fallback; a simulated image-optimizer 404 also renders that fallback; a nonexistent product renders the not-found UI and `noindex`.
- Production-browser checks verified zoom open/close via Escape and close button with focus restoration, category navigation, product-card URL, one visible shared header/footer, no horizontal overflow at 360 CSS pixels, and unauthenticated add-to-cart redirection back to login with a product return path.
- With the backend stopped, the product route showed a safe connection error and retry control; after the API restarted, the real product loaded again. No healthy-route browser console errors or stale production asset 404s were observed.
- An authenticated cart/Buy Now mutation was not exercised because no test customer account is available and writing to a live customer cart would persist data. Existing cart/provider behavior is reused.
- The current live catalog has no second listing in product 13's category, so related products are correctly omitted. Seller profile, multiple product images, variants, reviews/ratings, comparison attributes, discounts, delivery details and customer returns remain unsupported by the current contracts.
- At this milestone there was no frontend automated test runner; Node/Vitest tests were added later. Production-browser checks supplemented lint, type-check, build and backend tests.

## Milestone 5 delivered: persistent customer wishlists

### Files created

- Backend: `backend/app/routes/wishlists.py`, `backend/app/services/wishlist_service.py`, `backend/migrations/2026_12_08_add_customer_wishlists.sql`, `backend/migrations/rollback_2026_12_08_add_customer_wishlists.sql`, `backend/tests/test_wishlists.py`, `backend/tests/test_wishlist_routes.py`
- Frontend: `frontend/src/components/products/wishlist-provider.tsx`, `frontend/src/lib/api/wishlists.ts`, `frontend/src/types/wishlist.ts`

### Files modified

- Backend: `backend/app/main.py`, `backend/app/models.py`, `backend/app/schemas.py`, `backend/app/services/__init__.py`
- Frontend: `frontend/src/app/layout.tsx`, `frontend/src/components/layout/site-header.tsx`, `frontend/src/components/products/product-preferences-provider.tsx`, `frontend/src/components/products/product-wishlist-button.tsx`, `frontend/src/components/products/wishlist-page-content.tsx`, `frontend/src/lib/api/endpoints.ts`
- Documentation: this roadmap, the API contract matrix, and the feature status.

### Implementation and API boundaries

- Added customer-only, ownership-checked APIs for listing, creating, renaming, deleting, reading, and updating wishlist lists/items, plus guest-ID merge. Product details are returned only while the listing is publicly eligible; unavailable saved IDs remain visible as unavailable without leaking product details.
- Added SQLAlchemy models and an additive PostgreSQL migration for `wishlists` and `wishlist_items`. Application startup deliberately excludes these tables from `create_all`; deployment must apply the forward migration explicitly. The rollback migration drops only these two tables.
- The frontend now uses a typed authenticated API wrapper and customer-scoped provider. It supports multiple lists and item actions while retaining guest-only behavior when signed out. A pending guest merge is tagged with the customer ID, retried after failure, and cleared only after server confirmation; a different signed-in customer cannot submit that pending merge.
- Existing recently viewed IDs remain device-local and are preserved while wishlist state is reconciled. The UI distinguishes account-synced wishlists from device-only items and reports unavailable items and API failures without fake success.
- The API enforces customer role, active account, ownership, unique case-insensitive list names, one default list, up to 20 lists, up to 500 items per list, and bounded pagination. See the [API contract matrix](./frontend-api-contract-matrix.md) for routes and response details.

### Verification and deployment requirements

- Backend suite: 78 tests passed, including service behavior, constraints, route authorization, schema validation, and OpenAPI contracts.
- Frontend `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass.
- Browser smoke checks verified guest rendering, failed-sync retention/retry, successful account sync, account-switch protection, list creation/renaming/copy/move/removal, no page errors, one shared header/footer, and no horizontal overflow at 360px. These checks used a temporary mock API and did not modify a real account or database.
- The database migration has **not** been applied to a real database. Apply `backend/migrations/2026_12_08_add_customer_wishlists.sql` during deployment before enabling the wishlist endpoints; keep the rollback script available for the deployment recovery plan.
- Recently viewed synchronization, product comparison, address book, and recommendations remain outside this milestone and need separate API/data contracts.

## Milestone 6 delivered: reviews, offers, returns and notifications

### Implemented scope and policies

- Added customer-facing, verified-purchase review listing and create/edit/delete actions. The backend remains authoritative for delivered-order eligibility and the one-review-per-customer/product rule; reviews publish immediately.
- Added coupon validation at checkout with a server-calculated preview. The order request includes the selected code and the backend revalidates it when creating the order; the displayed preview is not treated as a final charge.
- Coupon quota is reserved atomically when an order is created, counted against global and per-customer limits, and marked redeemed only after Razorpay confirms a captured payment. Reservations are released when an eligible unpaid order is cancelled before a Razorpay order exists. A pending order with a provider order retains its reservation because payment may still complete; there is no automatic reservation expiry.
- Added owner-only order status timelines and customer return requests. Returns are full-order requests for paid, delivered orders within seven calendar days of delivery, require admin approval, and use the existing full-order Razorpay refund operation.
- A rejected return can be resubmitted while the order remains eligible; each prior decision remains in the admin/customer history.
- Added an in-app notification center with unread count, read actions and cursor-based loading. No carrier, email or SMS integration was added.
- Added admin coupon create/edit/activate controls and a return queue with approve/reject and refund-status refresh. Authorization and ownership are enforced by the backend as well as the frontend route guards.
- Vendor/admin UI does not receive customer notification or return-request capabilities. Shipment status changes remain admin-only.

### Files created and modified

- Backend created: `backend/app/core/coupon_service.py`, `backend/app/core/notification_service.py`, `backend/app/core/return_service.py`, `backend/app/core/review_service.py`; Phase 6 route modules and focused service/route tests; forward and rollback SQL migration files.
- Backend modified: `backend/app/main.py`, models, schemas, orders and payment/refund routes.
- Frontend created: Phase 6 typed API wrappers/types, notification provider/center and route, product reviews, order activity/returns center and route, admin commerce management.
- Frontend modified: root provider composition, shared header, checkout, product detail, order detail, admin dashboard, order types and endpoint constants.

### Database and API rollout

- `backend/migrations/2026_12_08_add_phase6_customer_commerce.sql` is **not applied**. Phase 5's `2026_12_08_add_customer_wishlists.sql` is also still pending. Phase 6 does not reference or depend on wishlist tables. Coupon redemptions distinguish pending reservations from paid redemptions; return requests use a partial unique index so a rejected request can be retried without losing history.
- No migration runner or schema ledger is configured. Take and verify a database backup, inspect the target schema, and apply the reviewed Phase 6 SQL explicitly with a PostgreSQL client in a single transaction before deploying the Phase 6 API. The Phase 5 migration can be applied independently. Do not run the rollback on a live database without a separately approved data-recovery plan.
- The new API paths and access rules are recorded in [frontend-api-contract-matrix.md](./frontend-api-contract-matrix.md). Deployment integration against PostgreSQL remains blocked on the approved migration; tests use isolated SQLite.

### Verification and remaining limitations

- Backend suite: 94 tests passed, including Phase 6 route and service coverage. Frontend ESLint, TypeScript validation and production build pass.
- Browser smoke checks confirmed the guest homepage and protected-page redirect, exactly one shared header/footer, and no horizontal overflow at a 360px viewport. No customer mutation was run against a real account.
- At this milestone the repository had no frontend automated test runner; Node/Vitest tests were added later. Authenticated browser workflows use no live test account; Phase 6 API behavior is covered by backend tests and frontend error/retry states.
- No email/carrier notifications, partial refunds, free orders, legacy delivery-date fabrication, automatic reservation expiry, or personalized recommendations are implemented. Legacy orders without a trustworthy delivery timestamp are not return-eligible.
- The pending wishlist and Phase 6 migrations must be applied explicitly in the intended environment. Neither was applied during this milestone.

## Phase 7 delivered: full application regression testing

This phase is a regression gate, not a feature redesign. It does not change customer, vendor, admin, payment, or database behavior.

### Automated regression coverage

- Added isolated SQLite route/service tests for customer and vendor registration, login and `/auth/me`, duplicate/invalid credentials, expired JWTs, inactive accounts, role restrictions, pending/rejected vendor restrictions, admin vendor approval/rejection, and admin route dependencies.
- Added product CRUD ownership tests for approved vendors, admin listing access, customers, and pending vendors.
- Added cart and checkout tests covering stock limits, cart item ownership, quantity updates/removal, stock decrement/restoration, order history, and order ownership.
- Added mocked Razorpay tests covering INR-paise order creation, provider-order reuse, ownership checks, signature failure, provider order/currency/capture/amount validation, duplicate verification, and rejection of live-key configuration. No real payment was attempted.
- Existing tests continue to cover catalog filters, image upload and Cloudinary cleanup retry/ownership, refund validation/auditing, persistent wishlist services, and Phase 6 coupons, reviews, returns, notifications, and status history.
- Historical Phase 7 verification: 108 backend tests passed, 47 subtests passed, with one pre-existing Starlette deprecation warning. Python compilation, frontend ESLint, TypeScript validation, and production build passed. The frontend test runner was added after that checkpoint.

### Browser and integration checks

- The local read-only health endpoint returned 200. The public catalog endpoint returned the documented paginated shape with 3 products and the expected product fields.
- Browser viewport checks at 360, 390, 768, and 1280 CSS pixels found no horizontal overflow, one header, one main landmark, and one footer. The page reported no broken images and no JavaScript page errors.
- The browser environment repeatedly failed the Next.js development HMR WebSocket handshake. Attempts to exercise the carousel and authenticated redirect did not establish reliable client-side behavior; do not mark those flows as browser-verified. No account mutations were attempted.
- Customer/vendor/admin authenticated browser journeys, Cloudinary live uploads/deletions, live refund execution, and real PostgreSQL commerce writes were not performed.

### Database prerequisite discovered

- Read-only PostgreSQL schema introspection found both Phase 5 wishlist tables absent.
- Phase 6 table names are present, but the schema is incomplete: `orders` lacks `subtotal_amount`, `discount_amount`, `coupon_code`, and `delivered_at`; `coupon_redemptions` lacks `status`; and the Phase 6 order check constraint is absent.
- This conflicts with the earlier documentation that the Phase 6 migration was simply unapplied. No migration or data write was performed during this audit. Because the forward SQL uses `CREATE TABLE IF NOT EXISTS`, blindly rerunning it would not repair columns missing from existing tables. The current schema must be compared with the migration and repaired through an operator-reviewed, additive migration before Phase 5/6 live workflows are enabled.
- Passing isolated SQLite tests does not establish PostgreSQL migration state. Database-backed wishlist, coupon/order, review eligibility, return/refund, tracking, and notification integration remains blocked until the schema is reconciled and approved.

### Remaining risks

- At the Phase 7 checkpoint, no frontend test runner or `httpx` ASGI test client was configured. Current backend tests still primarily exercise route/service functions against isolated SQLite, so they do not prove a target PostgreSQL schema or live payment integration.
- Authenticated manual browser workflows require test accounts and stable development-server/browser tooling. Browser HMR handshake errors prevented reliable interactive verification.
- Payment/provider tests use mocks only; no Razorpay TEST-mode provider transaction was initiated.
