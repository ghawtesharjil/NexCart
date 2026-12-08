# NexCart frontend feature status

**Audit snapshot:** 2026-12-08. Status reflects checked-in UI/services and registered backend routes, not roadmap intent.

Legend: **Implemented** = working frontend flow backed by existing API; **Partial** = a basic flow exists but important marketplace behavior is missing; **Not implemented** = no corresponding production UI/API.

## Customer

| Area | Status | Current implementation / gap |
|---|---|---|
| Responsive site frame | Implemented | Shared header/footer, responsive navigation and design tokens; see Phase 1 milestone. |
| Home and brand/about | Partial | Phase 2 adds an accessible manual hero carousel, live category links, catalog highlights, conditional fashion/electronics groups, non-personalized discovery, device-local recently viewed items, marketplace banners and verified-truth trust copy. API loading/retry/error/empty states are included. Deals, trends, bestsellers, new arrivals and campaigns are not asserted because their supporting data/services do not exist. |
| Catalog | Partial | Phase 2 adds client-side search, category filter, sort, pagination, URL-seeded `q`/`category`, retry/error/empty states and responsive cards over the public `GET /products` response. The backend returns the full list without discovery parameters; server-side filtering and pagination remain a scale/API gap. |
| Product detail | Partial | Fetches one product, displays one optional image, price, category, stock and description, supports quantity/add-to-cart, device-local wishlist and recently viewed tracking. No gallery, variants, seller storefront, compare, reviews or ratings. |
| Cart | Implemented | Authenticated server cart; add/update/remove/clear, stock-aware controls, error/retry and empty states. |
| Checkout and payment | Partial | Shipping address and order creation, order detail and Razorpay test checkout/verification are integrated. No saved addresses, delivery choices, taxes, promotions or webhook/reconciliation flow. |
| Authentication/account | Partial | Customer/vendor registration, login and verified `/auth/me` session; basic customer account view. No profile editing, password reset, refresh, server logout, or address book. Access token is stored in `sessionStorage` (XSS exposure risk). |
| Orders | Partial | History, detail, pending-order cancellation, retry/reorder flows exist. No shipment tracking, delivery estimates or vendor fulfillment visibility. |
| Returns/refunds | Not implemented in UI | Backend provides customer refund listing and admin full-refund operations, but no customer return/request flow or admin refund screens. |
| Wishlist / recently viewed / compare | Partial | Phase 2 provides a device-local wishlist and recently viewed IDs, with explicit no-account-sync messaging and live-catalog resolution. No server API, account synchronization, multiple lists, or product comparison. |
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
