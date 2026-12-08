# NexCart frontend feature status

**Audit snapshot:** 2026-12-08, updated for Phase 3. Status reflects checked-in UI/services and registered backend routes, not roadmap intent.

Legend: **Implemented** = working frontend flow backed by existing API; **Partial** = a basic flow exists but important marketplace behavior is missing; **Not implemented** = no corresponding production UI/API.

## Customer

| Area | Status | Current implementation / gap |
|---|---|---|
| Responsive site frame | Implemented | Shared header/footer, responsive navigation and design tokens; see Phase 1 milestone. |
| Home and brand/about | Partial | Phase 2 adds an accessible manual hero carousel, live category links, catalog highlights, conditional fashion/electronics groups, non-personalized discovery, device-local recently viewed items, marketplace banners and verified-truth trust copy. Product collections and recently viewed IDs resolve through the Phase 3 paginated catalog API. API loading/retry/error/empty states are included. Deals, trends, bestsellers, new arrivals and campaigns are not asserted because their supporting data/services do not exist. |
| Catalog | Partial | Phase 3 adds URL-shareable server-side search, category/price/stock filters, sorting, pagination, category counts, a mobile filter dialog, and accessible catalog-backed search suggestions. It preserves the legacy full-list endpoint and its public visibility rules. Structured facets/taxonomy and merchandising signals remain unavailable. |
| Product detail | Partial | Server-renders current product data and metadata; provides an accessible zoom dialog for the single optional image, image fallback, category link, stock/quantity controls, retry/not-found states, category-based related listings, device-local wishlist/recently viewed, and existing add-to-cart/Buy Now flows. No multi-image gallery, variants, public seller profile, comparison, reviews or ratings API. |
| Cart | Implemented | Authenticated server cart; add/update/remove/clear, stock-aware controls, error/retry and empty states. |
| Checkout and payment | Partial | Shipping address and order creation, order detail and Razorpay test checkout/verification are integrated. No saved addresses, delivery choices, taxes, promotions or webhook/reconciliation flow. |
| Authentication/account | Partial | Customer/vendor registration, login and verified `/auth/me` session; basic customer account view. No profile editing, password reset, refresh, server logout, or address book. Access token is stored in `sessionStorage` (XSS exposure risk). |
| Orders | Partial | History, detail, pending-order cancellation, retry/reorder flows exist. No shipment tracking, delivery estimates or vendor fulfillment visibility. |
| Returns/refunds | Not implemented in UI | Backend provides customer refund listing and admin full-refund operations, but no customer return/request flow or admin refund screens. |
| Wishlist / recently viewed / compare | Partial | Phase 5 adds account-owned persistent multiple wishlists, customer-only API operations, and a guarded/retryable guest-to-account merge. Recently viewed IDs remain device-local; product comparison has no UI/API. |
| Coupons / offers / notifications / recommendations | Not implemented | No UI or corresponding backend contract. |
| Accessibility/mobile | Partial | Semantic labels, focus styles, keyboard-operable controls and responsive layouts exist; no automated accessibility suite or full cross-device audit is configured. |

## Vendor

| Area | Status | Current implementation / gap |
|---|---|---|
| Registration and approval | Implemented | Vendor registration, profile create/update, pending/rejected/approved state pages and admin decision support. |
| Dashboard/profile | Partial | Approved vendor dashboard validates profile and links product/profile management. Profile has business identity/contact fields only; no storefront page or meaningful analytics. |
| Product and inventory management | Partial | Create/edit/list products and upload/remove a Cloudinary image; stock is editable. No variants, bulk operations, inventory alerts or moderation status. |
| Order processing | Not implemented in UI | Backend exposes read-only `/orders/vendor/my`; no vendor order screen or vendor status mutation endpoint. |
| Returns and sales analytics | Not implemented | No frontend or backend contract. |

## Admin

| Area | Status | Current implementation / gap |
|---|---|---|
| Dashboard | Partial | Admin screen aggregates vendor, product, order and image-cleanup operational data. No KPI/reporting/analytics API. |
| Vendor review | Implemented | List and approve/reject actions use backend routes; profile requirement is enforced server-side. |
| Catalog | Partial | Product list/read and product image-cleanup operations are surfaced. No catalog moderation/status workflow or category/brand/campaign management. |
| Orders | Partial | List and permitted order-status transitions are surfaced. No filtering/pagination and no refund actions in UI. |
| Refunds | Not implemented in UI | Backend supports admin full-refund create/detail/refresh and audit history. |
| Users, roles and auditability | Not implemented | No customer/account management or generic audit/permissions UI; only feature-specific cleanup/refund audits exist. |

## AI and personalization

All future AI capabilities are **not implemented**: conversational shopping, semantic search, personalized recommendations, review summaries, outfit suggestions, visual search and price alerts. No model provider, data contracts, indexing pipeline, privacy policy or AI API is present.

## Architecture, dependencies and testing

- Frontend: Next.js App Router, React, TypeScript, Tailwind CSS v4; shared typed API client; Phase 2 adds no runtime dependencies.
- Backend: FastAPI, Pydantic, SQLAlchemy and PostgreSQL; Razorpay payments; Cloudinary product image storage.
- API truth, Phase 2 data limits and missing contracts: [frontend-api-contract-matrix.md](./frontend-api-contract-matrix.md).
- Implementation order, dependencies, risks and testing approach: [frontend-implementation-roadmap.md](./frontend-implementation-roadmap.md).
- Existing backend test coverage is focused on product image handling/cleanup and refund service. Frontend has lint, TypeScript and build checks; no frontend automated test runner was present at audit time.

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
- Added the manual PostgreSQL migration `backend/migrations/2026_12_08_add_customer_wishlists.sql` and rollback script. Startup `create_all` excludes both new tables; operators must apply the migration explicitly before deploying the wishlist routes.
- Verification: 78 backend tests passed; frontend lint, TypeScript, and production build pass. Browser smoke checks verified guest rendering, sync failure retention/retry, successful account sync, account-switch protection, list create/rename/copy/move/remove, no page errors, one shared header/footer, and no horizontal overflow at 360px. Browser API calls used temporary mock data; no real user or database was changed.
- Remaining: apply and validate the migration against the target PostgreSQL environment; recently viewed sync, product comparison, saved addresses, and recommendations still need separate contracts and implementation.
