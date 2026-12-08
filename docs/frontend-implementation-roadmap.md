# NexCart frontend implementation roadmap

**Audit snapshot:** 2026-12-08  
**Scope:** Existing repository and registered FastAPI routes; no planned API is treated as implemented.

## Existing files and architecture

- `frontend/src/app/` is the Next.js App Router. Existing routes cover home, about, login, registration, account, product list/detail, cart, checkout, customer orders, vendor onboarding/profile/products/dashboard, and admin.
- `frontend/src/components/` contains auth/cart/order providers and domain UI, shared layout, product, checkout, vendor and admin components. `frontend/src/components/ui/` provides button, card, container, input, loading, empty and error patterns.
- `frontend/src/lib/api/` centralizes typed HTTP requests and endpoint wrappers. `frontend/src/types/` mirrors the current auth, product, cart, order, vendor, payment and admin contracts.
- `frontend/src/app/globals.css` defines Tailwind v4 theme tokens. `frontend/next.config.ts` allows Cloudinary-hosted product images.
- `backend/app/main.py` registers auth, product, vendor, admin, cart, order, payment and refund routers. `backend/app/models.py` contains users, vendor profiles, products, cart/order records, refunds and image-cleanup/audit records. Pydantic contracts live in `backend/app/schemas.py`.
- PostgreSQL schema creation currently uses SQLAlchemy `create_all` at application startup, excluding the two product-image-cleanup tables. Product-image schema and cleanup tables have explicit SQL migrations. Verify deployment database state before changing models or applying migrations.
- Backend tests exist for product image storage/cleanup/routes/admin operations and refund service. The frontend has lint and production-build scripts but no checked-in frontend test runner or frontend test files.

## Audit findings

The codebase is beyond initial setup: customer authentication, public catalog/product details, cart, order creation/history/cancellation, Razorpay checkout/verification, vendor onboarding and product management, and admin vendor/order/catalog-image operations are implemented. The root README and parts of the frontend/API documentation have stale descriptions; see [frontend-feature-status.md](./frontend-feature-status.md) and [frontend-api-contract-matrix.md](./frontend-api-contract-matrix.md).

The current public product endpoint returns the full catalog; it has no server-side search, filter, sort or pagination parameters. Product data has one optional image URL and no variants, brands or category entities. Existing order fulfillment updates are admin-only. Refund APIs exist but are not integrated in the frontend.

## Recommended implementation order

| Phase | Scope | Dependencies / exit criteria |
|---|---|---|
| 1. Shared app frame and design system | Global responsive shell, navigation, footer, tokens, skip link and shared primitives. **Implemented in this milestone.** | Keep existing auth/cart/order providers and all route behavior; verify lint and production build. |
| 2. Homepage and initial discovery | **Implemented in milestone 2.** Responsive homepage sections, manual carousel, live categories/catalog, local wishlist/recent views, product cards, and loading/empty/error/retry states. | Uses live product data and avoids unsupported deals, ratings, ranking, campaign or personalization claims. |
| 3. Advanced catalog search and browsing | **Implemented in milestone 3.** Server-side search, category/price/stock filters, sorting, URL-shareable pagination, derived category counts, accessible suggestions, and efficient product-ID resolution. | Adds public `/products/catalog` and `/products/categories`; legacy `/products` is retained unchanged. Category names remain free-form strings; no taxonomy, facets, brand or merchandising fields are introduced. |
| 4. Product detail and seller context | Expand product detail/gallery and seller context; add variants only after defining product/variant data contracts. | Existing product has a single optional `image_url`, price, stock and free-form category. Requires model/schema/API work for galleries, variants, brands and structured categories. |
| 5. Customer shopping continuity | Persistent wishlist and multiple lists, recently viewed, profile editing/addresses, comparison, recommendations. | Requires authenticated persistence endpoints and database models for wishlists/lists, addresses and possibly recommendation signals. Browser-only persistence must be explicitly labelled and must not imply account synchronization. |
| 6. Reviews, offers, returns and notifications | Verified-purchase reviews/ratings, coupon validation, return/refund request flow, tracking and customer notifications. Integrate existing full-refund status reads. | No review, coupon, return request, shipment tracking, notification or delivery-status API exists. Existing refund APIs only expose a customer refund list and admin full-refund operations; they are not a customer return workflow. Confirm policy and authorization before API design. |
| 7. Vendor operations | Vendor order processing, return handling, analytics and complete storefront profile. | `/orders/vendor/my` is read-only and has no customer/address details; vendor profile provides business identity/contact only. Requires vendor fulfillment/returns APIs and aggregation/reporting APIs. |
| 8. Admin governance | Refund UI, user/account management, catalog moderation, categories/brands/campaigns, audit views and permissioned operations. | Vendor approval, orders/status changes and image-cleanup operations exist. Most requested admin-management APIs do not. Refund audit is persisted, but generic admin audit/user/catalog APIs are absent. |
| 9. AI capabilities | Conversational assistant, semantic/visual search, review summaries, fashion/outfit suggestions and price alerts. | Requires product metadata/indexing, consent/data-retention decisions, model/provider architecture and dedicated APIs. None is present today. |

## Risks and dependencies

- **API capability and scale:** Phase 3 adds server-side filtering and bounded pages, but catalog query performance still depends on database indexes and realistic production load. Categories are derived from free-form product strings and do not provide managed taxonomy or faceted counts.
- **Auth storage:** The current provider stores a verified access token in `sessionStorage`. This is tab-scoped but readable by JavaScript and therefore exposed to XSS. There is no refresh, revocation or logout API. A future HttpOnly-cookie design requires backend support and CORS/CSRF decisions.
- **Deployment/CORS:** Backend CORS currently allows localhost origins only. Add the deployed frontend origin through an explicit environment/deployment configuration before cross-origin production integration.
- **Payments/refunds:** Razorpay verification is server-authoritative and currently client-triggered; no webhook or idempotency endpoint is present. Refund APIs implement a full refund, admin initiated, with persisted status/audit; no customer request, partial refund or return eligibility policy exists.
- **Schema rollout:** Plan additive migrations, backup and rollback for new models. Do not rely on `create_all` as a production migration strategy.
- **Catalog trust and moderation:** Vendors can create/update their own listing; the current admin catalog view is not a moderation workflow. Product status, brand/category taxonomy and review state are not modeled.
- **Operational completeness:** No frontend API origin is committed; configure `NEXT_PUBLIC_API_BASE_URL` per environment. Never expose backend secrets to browser code.

## Testing strategy

1. For each frontend phase, run `npm run lint`, `npx tsc --noEmit`, and `npm run build` from `frontend/`.
2. Add focused component/utility or browser tests once a frontend test runner is selected; cover keyboard/mobile navigation, API loading/error/empty states, URL-state behavior, and permission-gated actions.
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
- There is no frontend automated component/browser test runner in the project.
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
