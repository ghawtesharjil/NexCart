# Sarvify frontend feature status

**Audit snapshot:** 2026-12-15, refreshed after UAT-16. Status reflects the checked-in UI/services, registered routes, current test suites, release gates, and a read-only inspection of the local PostgreSQL schema.

Legend: **Implemented** = working frontend flow backed by existing API; **Partial** = a basic flow exists but important marketplace behavior is missing; **Not implemented** = no corresponding production UI/API.

## UAT progression

| UAT | Status | Summary |
|---|---|---|
| UAT-01 | Complete | Compact catalog cards. |
| UAT-10 | Complete | HttpOnly cookie session with CSRF protection; no browser bearer-token or `sessionStorage` flow. |
| UAT-11 | Complete | Safe relative `returnTo` preservation. |
| UAT-12 | Complete | Customer name editing; password reset and saved addresses deferred. |
| UAT-13 | Complete | Customer-facing "Order status" wording and shipping-policy alignment. |
| UAT-14 | Complete | Eager loading for the first catalog image to protect LCP. |
| UAT-15 | Complete | Customer-facing and API branding, chatbot copy, and active project-status documentation aligned to Sarvify and current implementation. |
| UAT-16 | Complete | Added verification-only CI, aligned test/build requirements, and documented database, environment, and pre-release gates without selecting a deployment provider. |

## Customer

| Area | Status | Current implementation / gap |
|---|---|---|
| Responsive site frame | Implemented | Shared header/footer, responsive navigation and design tokens; see Phase 1 milestone. |
| Home and brand/about | Partial | Phase 2 adds an accessible manual hero carousel, live category links, catalog highlights, conditional fashion/electronics groups, non-personalized discovery, device-local recently viewed items, marketplace banners and verified-truth trust copy. Product collections and recently viewed IDs resolve through the Phase 3 paginated catalog API. API loading/retry/error/empty states are included. Deals, trends, bestsellers, new arrivals and campaigns are not asserted because their supporting data/services do not exist. |
| Catalog | Partial | Phase 3 adds URL-shareable server-side search, category/price/stock filters, sorting, pagination, category counts, a mobile filter dialog, and accessible catalog-backed search suggestions. It preserves the legacy full-list endpoint and its public visibility rules. Structured facets/taxonomy and merchandising signals remain unavailable. |
| Product detail | Partial | Server-renders current product data and metadata; provides an accessible zoom dialog for the single optional image, image fallback, category link, stock/quantity controls, retry/not-found states, category-based related listings, device-local wishlist/recently viewed, add-to-cart/Buy Now, and customer reviews. Reviews are verified-purchase only; listing, author edit/delete, rating, and eligibility use the Phase 6 API. No multi-image gallery, variants, public seller profile, or comparison. |
| Cart | Implemented | Authenticated server cart; add/update/remove/clear, stock-aware controls, error/retry and empty states. |
| Checkout and payment | Partial | Shipping address and order creation, coupon validation/preview and order revalidation, order detail, Razorpay checkout/verification, signed payment webhooks, and stale-order reconciliation are integrated. No saved addresses, delivery choices, taxes, or free orders. Provider-backed payment and production-database rollout still need environment-specific verification. |
| Authentication/account | Partial | Customer/vendor registration, login and verified `/auth/me` cookie session; access JWT is HttpOnly and 30 minutes, with signed double-submit CSRF protection and cookie-clearing logout. Customers can update their account name through `/auth/me` from `/account`; email remains read-only until a verification flow exists. No refresh-token rotation, password reset, or address book. |
| Orders | Partial | History, detail, pending-order cancellation, retry/reorder, owner-only internal fulfillment status timeline, and in-app order/return/refund notifications exist. Customer-facing order status reflects Sarvify's internal fulfillment stages; no carrier tracking or delivery ETA is available. |
| Returns/refunds | Partial | Customer can view eligible orders, submit a full-order return request within seven calendar days of delivery, and follow the admin decision/full-refund status. A rejected request may be resubmitted while the order remains eligible; prior requests remain in history. Admin can approve/reject and refresh Razorpay refund status. No partial refunds. |
| Wishlist / recently viewed / compare | Partial | Phase 5 adds account-owned persistent multiple wishlists, customer-only API operations, and a guarded/retryable guest-to-account merge. Recently viewed IDs remain device-local; product comparison has no UI/API. |
| Coupons / offers / notifications / recommendations | Partial | Admin-managed percentage/fixed coupons are validated at checkout; customer in-app notifications support read state and cursor paging. Campaign offers and personalized recommendations are not implemented. |
| Accessibility/mobile | Partial | Semantic labels, focus styles, keyboard-operable controls and responsive layouts exist; no automated accessibility suite or full cross-device audit is configured. |

## Vendor

| Area | Status | Current implementation / gap |
|---|---|---|
| Registration and approval | Implemented | Vendor registration, profile create/update, pending/rejected/approved state pages and admin decision support. |
| Dashboard/profile | Partial | Approved vendor dashboard validates profile and links product/profile management. Profile has business identity/contact fields only; no storefront page or meaningful analytics. |
| Product and inventory management | Partial | Create/edit/list products and upload/remove a Cloudinary image; stock is editable. No variants, bulk operations, inventory alerts or moderation status. |
| Order processing | Read-only (admin-managed) | Approved vendors can view status and order metrics for their own items through the dashboard and read-only `/orders/vendor/my` endpoint. Platform admins manage fulfillment transitions; vendor self-service status changes are out of launch scope. |
| Returns | Partial | Customers can submit eligible full-order return requests and follow request/refund status; an admin reviews decisions. No partial returns. |
| Sales analytics | Not implemented | No dedicated sales analytics or reporting API/UI. |

## Admin

| Area | Status | Current implementation / gap |
|---|---|---|
| Dashboard | Partial | Admin screen aggregates vendor, product, order and image-cleanup operational data; Phase 6 adds coupon management and return/refund review. No KPI/reporting/analytics API. |
| Vendor review | Implemented | List and approve/reject actions use backend routes; profile requirement is enforced server-side. |
| Catalog | Partial | Product list/read and product image-cleanup operations are surfaced. No catalog moderation/status workflow or category/brand/campaign management. |
| Orders | Partial | List and permitted order-status transitions are surfaced. No filtering/pagination; Phase 6 return approval invokes the existing full-refund path and exposes refund reconciliation. |
| Coupons and returns | Partial | Admin can create/edit/activate coupons, review customer return requests, approve/reject with reasons, and refresh supported Razorpay refund statuses. |
| User administration and auditability | Not implemented | No admin customer listing/deactivation or generic audit/permissions UI. Customer self-service profile editing is available from `/account`; only feature-specific cleanup/refund audits exist. |

## AI and personalization

The authenticated shopping chat is implemented with two modes: a local llama.cpp assistant and a grounded product/policy assistant that retrieves from `product_knowledge` using FastEmbed. The ingestion script and routes exist; semantic product search is separately feature-flagged and disabled by default. These are not hosted external LLM integrations. Personalized recommendations, review summaries, outfit suggestions, visual search and price alerts remain unimplemented.

## Architecture, dependencies and testing

- Frontend: Next.js App Router, React, TypeScript, Tailwind CSS v4; shared typed API client; Phase 2 adds no runtime dependencies.
- Backend: FastAPI, Pydantic, SQLAlchemy and PostgreSQL; Razorpay payments; Cloudinary product image storage.
- API truth, Phase 2 data limits and missing contracts: [frontend-api-contract-matrix.md](./frontend-api-contract-matrix.md).
- Implementation order, dependencies, risks and testing approach: [frontend-implementation-roadmap.md](./frontend-implementation-roadmap.md).
- Backend tests cover auth/CSRF, product image handling/cleanup, refunds, wishlists, Phase 6 services/routes, checkout, mocked Razorpay payments/webhooks, and chat. Frontend `npm test` runs Node tests and Vitest; `npm run lint` and `npx tsc --noEmit` cover lint and TypeScript. Browser automation is not configured as a repeatable suite.

## Phase 3 catalog discovery

- Implemented public `GET /products/catalog` and `GET /products/categories` routes using existing product and vendor tables; no migration or new category model is needed.
- Search, exact category, min/max price, stock availability, stable sorting, pagination and batched product-ID lookup are validated and applied server-side. Product results continue to use the established active/approved-vendor visibility query.
- The frontend now has a typed catalog client, URL state parsing/building, accessible debounced suggestions, responsive filter controls, filter chips, pagination, loading/error/empty states, and a mobile filter dialog.
- Homepage, header search, cart, wishlist, and reorder product resolution use the paginated endpoint instead of downloading all public products. Existing `GET /products` remains backward compatible.
- Catalog API contract tests cover search fields and literal matching, combined filters/sorting/pagination, stable out-of-range behavior, product-ID visibility, category counts, stock filtering, and invalid price ranges.
- Verification: all 65 backend unit tests pass; frontend ESLint, `npx tsc --noEmit`, and `npm run build` pass. Live catalog/categories endpoints returned the documented response shapes. Production-browser smoke checks confirmed one shared header/footer, category and product navigation, keyboard/pointer suggestions, mobile filter open/Escape close, no page errors, and no horizontal overflow at a 360px viewport.
- Remaining API/data gaps: managed category taxonomy/facets, ratings, original prices/discounts, brands, variants, campaigns, recommendations, and synchronized wishlist/recently-viewed data.

## Phase 4 product detail

- Implemented the product route with server-loaded public product data, product-specific metadata/JSON-LD, a custom not-found state, accessible single-image enlargement, and a fallback for absent or failed images.
- Reused the existing product preferences and cart providers. Wishlist/recently viewed remain device-local; Buy Now uses the normal cart mutation and routes to checkout only after success. Related listings are live category matches, not personalized recommendations.
- Consumed only the existing `GET /products/{product_id}` and `GET /products/catalog` contracts. No backend route or database change was made; seller identity, image galleries, variants, reviews, ratings, discounts, delivery information and returns remain unsupported.
- Verification: frontend lint, TypeScript, and production build pass; all 65 backend tests pass. Production-browser checks verified live product/image rendering, missing-image and simulated broken-image fallbacks, zoom Escape/close/focus restoration, category/product navigation, anonymous cart redirect, one visible shared header/footer, no 360px horizontal overflow, and API error/retry plus recovery.
- A non-existent product displays the not-found page and Next.js `noindex` marker. Because the lookup is inside a Suspense boundary, the streamed HTTP response is 200; Next.js documents this behavior for streamed `notFound()` responses. Authenticated cart mutation was not tested because no test customer account is available and no live cart write was appropriate.

## Phase 5 persistent wishlists

- Added customer-owned wishlist lists and items with a default list, create/rename/delete, item add/remove/move/copy, bounded pagination, and guest wishlist merge. The API requires an active customer account and enforces ownership; products no longer publicly eligible remain as unavailable IDs without exposing product details.
- Guest IDs remain local until the server confirms the merge. Pending merge data is bound to the customer ID so it cannot be submitted while another customer is active; failed sync remains retryable. Wishlist errors and unavailable items are surfaced rather than displayed as successful persistence.
- The existing product heart now uses account persistence when signed in and device-local state for guests. Recently viewed remains browser-local and is intentionally not described as account-synced.
- Added the manual PostgreSQL migration `backend/migrations/2026_12_08_add_customer_wishlists.sql` and rollback script. Startup `create_all` excludes both new tables. The migration has been applied to `marketnest_db`; each other environment must apply and verify it explicitly before deploying the wishlist routes.
- Verification: 78 backend tests passed; frontend lint, TypeScript, and production build pass. Browser smoke checks verified guest rendering, sync failure retention/retry, successful account sync, account-switch protection, list create/rename/copy/move/remove, no page errors, one shared header/footer, and no horizontal overflow at 360px. Browser API calls used temporary mock data and did not change real user data; the later schema-only migration is recorded below.
- Remaining: validate the migration in each other target PostgreSQL environment; recently viewed sync, product comparison, saved addresses, and recommendations still need separate contracts and implementation.

## Phase 6 reviews, offers, returns and notifications

- Implemented customer review listing and create/edit/delete using verified-purchase eligibility; ratings and text are supplied by the backend and displayed without fabricated values.
- Implemented checkout coupon validation and preview. Order creation submits the selected coupon code for server-side revalidation and final amount calculation.
- Coupon quota is reserved atomically at order creation and counts against global/per-customer limits; it is recorded as redeemed only after captured payment. Cancellation releases a reservation only when the order is safely cancellable before a Razorpay order exists. Provider orders awaiting payment retain their reservation.
- Implemented owner-only internal order status timelines, return request creation/history, and customer in-app notifications with read/unread state and pagination.
- A customer may resubmit a rejected return while the seven-day eligibility window remains open; rejected request history is preserved.
- Implemented admin coupon create/edit/activate and return approval/rejection/refund-status refresh. Backend authorization remains authoritative for all protected operations.
- Added Phase 6 API routes and SQLAlchemy models for reviews, coupons/redemptions, order status events, customer notifications and return requests. Existing Razorpay full-order refund operations are reused; no partial refund support was added.
- At Phase 6 implementation time, neither `backend/migrations/2026_12_08_add_phase6_customer_commerce.sql` nor the Phase 5 wishlist migration had been applied, and no migration was applied during that implementation. Phase 7's later read-only inspection found the wishlist tables absent and Phase 6 table names present with an incomplete schema; see the Phase 7 results below. Phase 6 remains independent of wishlist tables.
- Verification at that implementation milestone: 94 backend tests passed; frontend ESLint, TypeScript and production build passed. Browser smoke verified protected-page redirect, shared header/footer uniqueness and 360px no-overflow. Authenticated mutations were not tested against a real account. The Node/Vitest frontend test runner was added later.
- Remaining: apply and validate each relevant additive SQL migration in the target PostgreSQL environment before enabling its API; add browser automation with test credentials; no carrier/email/SMS integration, legacy delivery-date backfill, partial returns, or recommendation service.

## Current regression, database and checkout status (2026-12-15)

This is the current state; phase-specific verification notes above describe their historical implementation-time checks.

### Current verification

- Verification run for this snapshot: backend `pytest` reported **285 passed, 1 skipped** (one Starlette deprecation warning); frontend `npm test` reported **6 Node tests and 47 Vitest tests passed**; `npm run lint`, `npx tsc --noEmit`, `npm run build` with an HTTPS `NEXT_PUBLIC_API_URL`, and `git diff --check` passed.
- CI uses test-only SQLite and ephemeral signing keys. Its PostgreSQL integration test skips without a dedicated `POSTGRES_TEST_DATABASE_URL`; release database readiness remains an explicit operator gate.
- Backend tests use isolated SQLite for most route/service behavior. Razorpay provider calls are mocked; this does not verify a real provider payment or target PostgreSQL.
- Frontend tests comprise Node's built-in test runner plus Vitest. Lint and TypeScript checks are separate commands.
- A read-only schema check against the local `marketnest_db` confirmed `orders.delivery_fee`, `coupon_redemptions.status`, and `ck_orders_subtotal_discount_nonnegative`. The Phase 5 wishlist and relevant Phase 6 schema changes were applied locally. This is local evidence only, not a deployment readiness assertion.

### Database and checkout notes

- The Phase 5 wishlist and selected Phase 6/delivery-fee schema changes are present in the local `marketnest_db` development database. Do not infer that staging or production is migrated: inspect each target database and apply operator-reviewed migrations with a verified backup.
- Backend unit tests do not establish PostgreSQL schema readiness. Authenticated browser journeys, end-to-end writes against PostgreSQL, Cloudinary mutations, and Razorpay TEST MODE transactions remain environment-specific checks.
- Razorpay checkout integration includes signature verification, signed webhooks, and a reconciliation script. No live payment was made during this audit; for an uncertain checkout outcome, check the order's payment status before retrying.
- The payment webhook must be configured with the deployed webhook secret and public callback URL. The local test key or local database state is not evidence that a deployment is configured.
