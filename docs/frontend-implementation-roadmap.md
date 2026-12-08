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
| 2. Catalog discovery | Search, category/price/availability filters, sort, pagination, URL-state preservation and loading/empty/error states. | Current `/products` returns all rows without query parameters. For large catalogs, agree and document a paginated/filterable API contract before adding backend support; do not silently assume query semantics. |
| 3. Product detail and seller context | Expand product detail/gallery and seller context; add variants only after defining product/variant data contracts. | Existing product has a single optional `image_url`, price, stock and free-form category. Requires model/schema/API work for galleries, variants, brands and structured categories. |
| 4. Customer shopping continuity | Persistent wishlist and multiple lists, recently viewed, profile editing/addresses, comparison, recommendations. | Requires authenticated persistence endpoints and database models for wishlists/lists, addresses and possibly recommendation signals. Browser-only persistence must be explicitly labelled and must not imply account synchronization. |
| 5. Reviews, offers, returns and notifications | Verified-purchase reviews/ratings, coupon validation, return/refund request flow, tracking and customer notifications. Integrate existing full-refund status reads. | No review, coupon, return request, shipment tracking, notification or delivery-status API exists. Existing refund APIs only expose a customer refund list and admin full-refund operations; they are not a customer return workflow. Confirm policy and authorization before API design. |
| 6. Vendor operations | Vendor order processing, return handling, analytics and complete storefront profile. | `/orders/vendor/my` is read-only and has no customer/address details; vendor profile provides business identity/contact only. Requires vendor fulfillment/returns APIs and aggregation/reporting APIs. |
| 7. Admin governance | Refund UI, user/account management, catalog moderation, categories/brands/campaigns, audit views and permissioned operations. | Vendor approval, orders/status changes and image-cleanup operations exist. Most requested admin-management APIs do not. Refund audit is persisted, but generic admin audit/user/catalog APIs are absent. |
| 8. AI capabilities | Conversational assistant, semantic/visual search, review summaries, fashion/outfit suggestions and price alerts. | Requires product metadata/indexing, consent/data-retention decisions, model/provider architecture and dedicated APIs. None is present today. |

## Risks and dependencies

- **API capability and scale:** A client-side filter over the complete current product list is not a scalable substitute for a paginated catalog API. Resolve API contracts before implementing production-scale discovery.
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
