# E-Commerce Website Development Project

## 1. Project Overview

The E-Commerce Website is a web-based platform designed to allow customers to browse products, add products to their shopping cart, place orders, and make payments online. The platform will also provide vendors with the ability to manage their products, inventory, and orders, while administrators will manage users, vendors, products, transactions, and overall platform activities.

## 2. Project Objectives

- Develop a user-friendly e-commerce platform.
- Enable customers to purchase products online.
- Allow vendors to manage products and inventory.
- Provide administrators with centralized platform management.
- Implement secure authentication and authorization.
- Develop REST APIs for frontend and backend communication.

## 3. User Roles

### Customer
- Register and log in.
- Browse and search products.
- View product details.
- Add products to cart.
- Place orders.
- Track orders.
- Manage profile and addresses.

### Vendor
- Register and log in.
- Manage vendor profiles.
- Add and update own products, including product images.
- Manage inventory.
- View and process customer orders.

### Administrator
- Manage customers and vendors.
- Approve or reject vendor registrations.
- Manage product categories.
- Monitor orders and payments.
- View platform reports and analytics.

## 4. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, HTML, CSS, JavaScript |
| Backend | Python, FastAPI, SQLAlchemy(ORM) |
| Database | PostgreSQL |
| Authentication & Security | JWT Authentication, Role-Based Access Control (RBAC)|
| Payment Integration | Razorpay |
| Development & Version Control | Git, Visual Studio Code, Postman  |



python   
## Product image storage

Product image uploads are handled by the FastAPI backend and stored in
Cloudinary. Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
`CLOUDINARY_API_SECRET` in the backend runtime environment only. Do not expose
these settings to the frontend.

Before deploying the image schema, take and verify a database backup, then
apply the additive migrations in order:

1. `backend/migrations/2026_12_07_add_product_image_fields.sql` adds nullable
   image URL and Cloudinary public ID columns.
2. `backend/migrations/2026_12_07_add_product_image_cleanup_outbox.sql` adds
   the cleanup outbox table.
3. `backend/migrations/2026_12_07_add_product_image_cleanup_requeue_audit.sql`
   adds bounded manual-requeue tracking and the admin audit history table.

Neither migration is applied automatically. Existing product records are not
modified by these migrations. An active admin can inspect cleanup jobs with
`GET /products/image-cleanups`, inspect one job and its requeue history with
`GET /products/image-cleanups/{job_id}`, trigger one bounded batch of due jobs
with `POST /products/image-cleanups/retry`, and explicitly requeue an exhausted
job with `POST /products/image-cleanups/{job_id}/requeue`. Automatic attempts
are limited to eight per cycle; manual requeues are audited and limited to
three per job. Exhausted jobs remain recorded for operator review.

## Customer commerce migrations

Phase 5 wishlists and Phase 6 customer commerce each have an explicit SQL
migration; application startup does not create their tables. Phase 6 does not
depend on the wishlist tables. At Phase 6 implementation time, both migrations
were unapplied. The wishlist migration was subsequently applied to
`marketnest_db` during the wishlist API repair. Subsequent local schema
repairs are summarized below; this does not establish readiness of any
deployment database.

Before deploying either API, take and verify a database backup, inspect the
target schema, and have an operator review the migration SQL. This repository
does not include Alembic, a migration runner, or a schema-version ledger.
Use a PostgreSQL-compatible `MIGRATION_DATABASE_URL` supplied through the
operator's secure environment, then apply each migration in a transaction
with `ON_ERROR_STOP` enabled:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --single-transaction --file "backend\migrations\2026_12_08_add_customer_wishlists.sql"
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --single-transaction --file "backend\migrations\2026_12_08_add_phase6_customer_commerce.sql"
```

The Phase 6 migration may be applied independently if wishlists are not being
deployed. It adds commerce columns/tables and backfills only the new
`orders.subtotal_amount` column from existing order totals; it does not change
existing order totals/statuses or fabricate delivery dates/history. Verify
the resulting schema before deploying code that uses the new routes. Never
print or commit the migration connection string. The corresponding rollback
scripts remove the feature tables/data and are not routine recovery commands;
use them only with explicit approval and a verified recovery plan.

Phase 7 regression checks used isolated SQLite databases and did not apply
either feature migration. A read-only inspection on 2026-12-08 found the
wishlist tables absent and an incomplete Phase 6 schema. The focused
`backend/migrations/2026_12_10_add_customer_history_columns.sql` migration was
applied to `marketnest_db` on 2026-12-10 after approval. It added only the four
nullable order history columns and nullable return rejection-reason column;
no order or return rows were updated or deleted. The existing
`backend/migrations/2026_12_08_add_customer_wishlists.sql` migration was later
applied to `marketnest_db` after confirming both wishlist tables were absent
and their referenced tables existed. It created only the wishlist schema; no
existing wishlist data was present to modify. The Phase 6
`coupon_redemptions.status` column and
`ck_orders_subtotal_discount_nonnegative` constraint were absent in the
read-only `marketnest_db` inspection at that time. Do not infer the full Phase
6 migration is applied from table names or blindly rerun it:
`CREATE TABLE IF NOT EXISTS` does not repair columns on pre-existing tables.

**Local schema update (2026-12-15):** A subsequent read-only check confirmed
`orders.delivery_fee`, `coupon_redemptions.status`, and
`ck_orders_subtotal_discount_nonnegative` in the local `marketnest_db`.
This is not evidence that staging or production is migrated; follow the
operator-reviewed preflight and migration gates for each deployment target.

The narrowly scoped
`backend/migrations/2026_12_14_repair_phase6_coupon_schema.sql` repairs only
`public.coupon_redemptions.status` and
the directly related `public.coupon_redemptions.ck_coupon_redemptions_status`
and `public.orders.ck_orders_subtotal_discount_nonnegative` constraints. It takes an
`ACCESS EXCLUSIVE` lock on those two tables, so schedule a maintenance window.
It does not update or delete existing rows. If `status` is absent while
redemption rows exist, or existing order accounting values violate the check,
the migration fails closed; do not infer historical redemption statuses or
edit order values to force it through. Resolve those cases with an
operator-reviewed, evidence-based data plan first. Apply only after confirming
the target database identity, taking and verifying a backup, and reviewing the
SQL on a restored staging copy.

For each target environment, supply connection strings through secure
environment variables; never print them or commit them. Example backup and
read-only preflight:

```powershell
pg_dump --format=custom --file "$env:BACKUP_FILE" "$env:MIGRATION_DATABASE_URL"
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --command "SELECT to_regclass('public.orders') AS orders, to_regclass('public.coupon_redemptions') AS coupon_redemptions; SELECT COUNT(*) AS redemption_rows FROM public.coupon_redemptions; SELECT COUNT(*) AS invalid_order_rows FROM public.orders WHERE subtotal_amount IS NULL OR discount_amount IS NULL OR subtotal_amount < 0 OR discount_amount < 0 OR discount_amount > subtotal_amount;"
```

Set `BACKUP_FILE` to an approved secure backup destination and verify that
the backup can be restored before proceeding. Have the database operator
review the preflight results and migration, then apply it transactionally:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --single-transaction --file "backend\migrations\2026_12_14_repair_phase6_coupon_schema.sql"
```

Verify the resulting column and both validated constraints:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --command "SELECT column_name, data_type, character_maximum_length, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='coupon_redemptions' AND column_name='status'; SELECT conname, pg_get_constraintdef(oid), convalidated FROM pg_constraint WHERE (conrelid='public.coupon_redemptions'::regclass AND conname='ck_coupon_redemptions_status') OR (conrelid='public.orders'::regclass AND conname='ck_orders_subtotal_discount_nonnegative');"
```

Coupon workflow integration tests require `POSTGRES_TEST_DATABASE_URL` to
point to a dedicated PostgreSQL test database with this repair applied. They
use a transaction and roll back test rows; they must not be pointed at
production. From `backend/`, run
`.\venv\Scripts\python.exe -m pytest -q tests\test_coupon_postgres_integration.py`.
There is intentionally no rollback migration: dropping the new status column
or check would discard useful state or weaken data integrity.

Coupon limits reserve a quota slot when an order is created, mark it redeemed
only after a captured payment is verified, and release it when an unpaid order
is cancelled or expires. Razorpay payment state is reconciled through a
signature-verified webhook and a bounded stale-order reconciliation job.

### UAT-05 Razorpay webhook and unpaid-order reconciliation

Apply the webhook receipt migration to the configured PostgreSQL database:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --single-transaction --file "backend\migrations\2026_12_14_add_razorpay_webhook_events.sql"
```

Verify the receipt table before enabling the Dashboard webhook:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --command "SELECT to_regclass('public.razorpay_webhook_events') AS razorpay_webhook_events;"
```

Configure these backend environment variables without committing secrets:

- `RAZORPAY_WEBHOOK_SECRET`: the webhook secret configured in the Razorpay
  Dashboard; it is separate from `RAZORPAY_KEY_SECRET`.
- `RAZORPAY_UNPAID_ORDER_TTL_MINUTES`: local unpaid-order TTL (default `60`).
- `RAZORPAY_RECONCILIATION_BATCH_SIZE`: maximum orders checked in one run
  (default `100`).

In the Razorpay Dashboard, register the deployed API URL
`https://<api-domain>/payments/webhooks/razorpay`, set the same webhook secret,
and subscribe to `payment.captured`, `payment.failed`, and `order.paid`.
`payment.failed` reports a payment attempt, not a terminal order failure, so it
does not release reservations immediately.

### UAT-06 Delivery and tax-inclusive pricing

Merchandise prices include applicable taxes. Delivery is ₹49 when the
merchandise subtotal before coupons is below ₹499 and free at ₹499 or above.
Coupons apply to merchandise only; minimums and discount caps use the
pre-discount merchandise subtotal. The backend persists the delivery fee and
payable total, which is also the amount sent to Razorpay.

Before deploying the backend, apply the additive order-column migration:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --single-transaction --file "backend\migrations\2026_12_15_add_order_delivery_fee.sql"
```

Verify the new column and its legacy-safe default:

```powershell
psql "$env:MIGRATION_DATABASE_URL" --set ON_ERROR_STOP=on --command "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='delivery_fee';"
```

Run the bounded reconciliation command on a scheduler (for example, every five
minutes) from `backend/`, using the application's database and Razorpay
credentials:

```powershell
.\venv\Scripts\python.exe -m app.scripts.reconcile_razorpay_orders
```

The job checks provider order and payment status before expiring stale orders.
Captured payments missed by the browser callback are marked paid and coupon
reservations are redeemed. Orders with no captured payment and no active or
authorized attempt are locally expired; stock and any reserved coupon are
released in the same row-locked transaction. Razorpay Orders remain payable
after local expiry because the Orders API does not provide an order-cancel or
expiry operation. A later captured payment is recorded as paid on the cancelled
order, flagged in `public.razorpay_webhook_events.manual_review_required`, and
logged for manual refund/review; stock is not decremented or restored again.
Provider lookup failures retain reservations and make the CLI exit non-zero.
Review flagged receipts with:

```sql
SELECT event_id, event_type, razorpay_order_id, payment_id, review_reason,
       received_at
FROM public.razorpay_webhook_events
WHERE manual_review_required = TRUE
ORDER BY received_at;
```

In production, set `APP_ENV=production` with the account's live
`RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Local development continues to
require Razorpay test credentials.

Return requests preserve rejected history and allow another request while the
order remains within its eligibility window.

## 5. Core Features

1. User Registration and Login
2. Role-Based Access Control
3. Product Management
4. Product Search and Filtering
5. Shopping Cart
6. Order Management
7. Payment Integration
8. Inventory Management
9. Customer Dashboard
10. Vendor Dashboard
11. Admin Dashboard

## 6. Development Lifecycle

1. Business Requirements Document (BRD)
2. Functional Requirements Document (FRD)
3. Use Case Diagrams and User Stories
4. UI/UX Wireframes
5. Database Design (ER Diagram)
6. Backend Development
7. API Development and Testing
8. Frontend Development
9. Frontend and Backend Integration
10. End-to-End Testing
11. Deployment

## 7. Git Development Workflow

- Initialize Git repository.
- Create and manage development branches.
- Commit changes regularly.
- Push code to GitHub.
- Track project changes using Git.
- Maintain project documentation.

## 8. Project Status

The repository includes an operational FastAPI backend and a Next.js storefront foundation with customer authentication, catalog, cart, checkout/payments, customer orders, vendor onboarding/product management, and admin vendor/order/image-cleanup workflows. Several marketplace capabilities remain incomplete; the current audited status and next implementation phases are documented in:

- [Frontend feature status](docs/frontend-feature-status.md)
- [Frontend API contract matrix](docs/frontend-api-contract-matrix.md)
- [Frontend implementation roadmap](docs/frontend-implementation-roadmap.md)
- [Release checklist and CI gates](docs/release-checklist.md)


