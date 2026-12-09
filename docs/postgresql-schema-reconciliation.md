# NexCart Phase 5/6 PostgreSQL schema reconciliation

## Corrected migration execution requirements

- Run each invocation of [the reconciliation migration](../backend/migrations/2026_12_08_reconcile_phase5_phase6_schema.sql)
  as one standalone transaction batch.
- Do not execute it statement-by-statement. An implicit commit or client-side
  transaction split can bypass the all-or-nothing rollback boundary.
- Before schema-only execution, complete database identity, fresh backup, and
  read-only structural/data preflights. Historical provenance approval is not
  required for this path; keep its marker at `NO`.
- The operator marker is only an authorization gate. It does not prove that
  historical orders came from the pre-Phase-6 route or that no external/manual
  pricing adjustment occurred.
- The migration requires exactly order IDs 1 through 19 and the audited
  19-order count before it permits historical accounting backfill.
- The default `nexcart.confirm_legacy_order_source='NO'` means schema-only
  reconciliation: structural schema changes may run, but no order accounting
  row is backfilled and no order total/status/item/shipping data is changed.
- Historical backfill requires changing the marker to `YES` only after
  independent provenance approval. A `YES` marker is never inferred from item
  totals or missing coupon-redemption rows.
- In schema-only mode, newly added `subtotal_amount` and `discount_amount`
  columns are nullable with no server default. Existing values remain untouched.
  Since the application ORM expects these fields to be non-null, do not run the
  application against the schema-only intermediate state.
  If provenance is later approved, a separate standalone rerun fills and
  validates the legacy values, then sets defaults and NOT NULL constraints.
  The migration is designed to accept either the schema-only column state
  (nullable, no default) or the already-backfilled state (NOT NULL, default 0)
  on rerun; this repeatability has not been validated by PostgreSQL execution.
- The original database remains blocked unless `nexcart.approve_original_database`
  is separately changed to `YES` after a fresh original-database backup and
  distinct explicit approval. Do not combine that approval with the disposable
  schema-only test.

## Static implementation status

The migration has static preflight checks for database identity, the exact
19-order baseline, wishlist table/column/key/sequence contracts, constraints,
and indexes. Some expression and predicate comparisons still rely on rendered
catalog text rather than a complete catalog-semantic equivalence check; this
is a known limitation and must be resolved before disposable execution.

The static implementation does not validate PostgreSQL parser behavior,
server catalog behavior, or actual execution. PostgreSQL-specific scenarios
still require an authorized disposable-database test.

## Required disposable-database validation

Before running the migration:

1. Independently verify the connected database is
   `marketnest_reconciliation_test`.
2. Review and export the remaining preflight evidence.
3. Confirm exactly order IDs 1 through 19 exist and all per-order item-total
   checks pass.
4. Keep the provenance marker at `NO` for schema-only testing. If a separate
   historical backfill is proposed, independently approve provenance; the
   marker itself is authorization only, not proof.
5. Test the schema-only invocation as an exact standalone transaction batch.
6. Verify no partial changes occur after any intentionally failing precondition.
7. Verify constraint definitions, validation/deferral state, index keys,
   predicates, expression keys, collations, operator classes, and sequences.
8. Run application-level Phase 5/6 regression tests against the disposable
   PostgreSQL database.

No PostgreSQL database behavior is considered validated until these disposable
checks pass.
- Run and pass disposable-database testing before any original-database
  deployment. Take a fresh original-database backup and obtain separate explicit
  original-database approval before that deployment.

**Historical audit note (2026-12-08):** the following sections record the
investigation of saved PostgreSQL audit exports against Phase 5/6 migrations,
SQLAlchemy models, application logic, and tests. Their findings remain audit
evidence; they are not claims of current database state or execution results.
Static corrections and the schema-only/backfill procedure above are later
changes. No database connection or SQL execution was performed for this
documentation update.

## Result in brief

The current result exports show the **same audited schema and order snapshot** in the labeled disposable and original directories:

- 17 public tables; 146 exported column rows; 56 index definitions.
- 188 constraint rows in each export. Names/types match; six allowed-value check definitions differ only in PostgreSQL’s textual rendering of equivalent array casts.
- All 19 order rows match on ID, total, status, payment status, and timestamps.
- The disposable identity result confirms `marketnest_reconciliation_test`. The original result files do not include a database-identity query result, so their `marketnest_db` provenance is based on the directory/task label, not independently echoed database identity.

The disposable findings are confirmed by the actual exports. The same object discrepancies appear in the labeled original exports. Important omissions beyond the supplied list are also confirmed: `ck_coupons_percentage_max`, `ck_return_requests_reason_length`, and `ck_return_requests_details_length` are absent. The return-request unconditional uniqueness is a **UNIQUE constraint** backed by its named unique index.

Tracked pre-Phase 6 source calculates order totals as the sum of stored item-line amounts, with no order-level coupon or other adjustment in that code path. This makes `subtotal_amount = total_amount` and `discount_amount = 0` appropriate only for orders proven to have been created by that path. The exports do not include per-order item sums or deployment provenance, so a safe backfill is not yet established. Do not infer the absence of external writes or product-level markdowns from source code alone.

## Audit files and comparison

There are 34 CSV files and one Markdown note in `database/schema-audit/` and its result subfolders.

### Actual result exports

| Target label | Result files |
|---|---|
| Disposable | `results/disposable/database_identity_disposable.csv`, `tables_disposable.csv`, `columns_disposable.csv`, `constraints_disposable.csv`, `indexes_disposable.csv`, `record_counts_disposable.csv`, `orders_preflight_disposable.csv` |
| Original | `results/original/tables_original.csv`, `columns_original.csv`, `constraints_original.csv`, `indexes_original.csv`, `record_counts_original.csv`, `orders_preflight_original.csv` |

These are exported CSV result rows, not query text. The disposable identity file contains `marketnest_reconciliation_test`. There is no equivalent original identity result.

### Query-only or partial files

- The four root files (`columns_2026_12_08.csv`, `constraints_2026_12_08.csv`, `indexes_2026_12_08.csv`, `phase5_phase6_tables_2026_12_08.csv`) contain SQL text, not results; their names do not match the query contents.
- The older general/targeted files in `results/disposable/` (`columns.csv`, `constraints.csv`, `indexes.csv`, the `coupon_redemptions_*` files, `orders_columns.csv`, `orders_existing_totals.csv`, `phase5_phase6_columns.csv`, `phase5_phase6_tables_disposable.csv`, `phase6_required_columns_disposable.csv`, `table_counts.csv`, and `wishlist_columns_disposable.csv`) contain query text.
- `results/original/phase5_phase6_tables_original.csv` is query text. `results/original/record_counts_original.csv` is the actual count export listed above.
- `results/disposable/coupon_redemptions_preflight.csv` is a query for order rows, not coupon-redemption rows.
- `results/disposable/confirmed-findings.md` records two absences, now corroborated by the column result: `orders.subtotal_amount` and `coupon_redemptions.status`.

The exported column rows include table/ordinal/column, broad PostgreSQL `data_type`, nullability, and default. They **do not** include character maximum lengths, numeric precision/scale, `udt_name`, or sequence ownership. Constraint exports include definitions and FK actions, but not constraint validation/deferrability. Index exports include `indexdef`, but not validity/readiness. These are remaining evidence limits, not asserted discrepancies.

### Exact comparison results

| Export comparison | Result |
|---|---|
| `tables_disposable.csv` vs `tables_original.csv` | 17 rows each; identical. |
| `columns_disposable.csv` vs `columns_original.csv` | 146 rows each; identical across exported fields. |
| `indexes_disposable.csv` vs `indexes_original.csv` | 56 rows each; identical definitions. |
| `constraints_disposable.csv` vs `constraints_original.csv` | 188 rows each; same names and types. Six enumerated CHECK expressions are text-rendered differently but express the same allowed values. |
| `orders_preflight_disposable.csv` vs `orders_preflight_original.csv` | 19 rows each; identical across ID, total, order/payment status, and timestamps. |
| `record_counts_disposable.csv` vs `record_counts_original.csv` | Identical counts and table-presence statuses for the listed commerce tables. |

## Expected versus observed objects

“Both” means the exports stored under both target folders. Exact expected definitions are in `backend/migrations/2026_12_08_add_customer_wishlists.sql`, `backend/migrations/2026_12_08_add_phase6_customer_commerce.sql`, and `backend/app/models.py`. Exported column inventories do not expose type bounds/precision, as noted above.

| Database | Table/object | Expected definition | Observed definition | Source-code evidence | Required repair | Data migration risk |
|---|---|---|---|---|---|---|
| Both | `wishlists` | Serial PK; customer FK cascade; name/default/timestamps; name CHECK; case-insensitive customer/name unique index; one-default partial unique index; customer/update index. | Table absent from both table inventories and both count exports. | Wishlist migration; `Wishlist` in `backend/app/models.py`; `backend/app/services/wishlist_service.py`. | Create the table, constraints, indexes, and owned sequence from the Phase 5 contract after validating referenced key types and existing-object state. | No table data to transform if absence is reconfirmed; creation is additive. |
| Both | `wishlist_items` | Serial PK; wishlist/product cascading FKs; creation timestamp; unique wishlist/product; positive-product CHECK; two indexes. | Table absent from both table inventories and both count exports. | Wishlist migration; `WishlistItem`; wishlist service/routes. | Create with the Phase 5 contract after confirming `wishlists` and `products` keys. | No table data to transform if absence is reconfirmed. |
| Both | `orders` columns and CHECK | Existing columns plus `subtotal_amount NUMERIC(10,2) NOT NULL DEFAULT 0`, `discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0`, nullable `coupon_code VARCHAR(32)`, nullable `delivered_at TIMESTAMPTZ`; CHECK `subtotal >= 0 AND discount >= 0 AND discount <= subtotal`. | Actual 10 old columns; all four additions and `ck_orders_subtotal_discount_nonnegative` absent. 19 rows. | Phase 6 migration; `Order` model; order creation in `backend/app/routes/orders.py`; return eligibility in `backend/app/core/return_service.py`. The check was missing from `Order.__table_args__` and is now aligned. | Add the four columns; backfill only after exact 1–19 order-ID/count and per-order item-total preconditions pass; add the CHECK after validating its definition/data. Never update `total_amount`, payment status, or order status. | Highest data risk. IDs 6, 12, 19 are paid (their order status is `pending`). Keep all three existing totals/statuses; leave `delivered_at` NULL. |
| Both | `coupons` checks/index | Existing coupon columns; code-format, type, positive-value, percentage≤100, minimum, cap, per-customer, expiry checks; unique `lower(code)` index. | Coupon columns are present; table has zero rows. `uq_coupons_code_ci` exists. Missing `ck_coupons_code_format` **and** `ck_coupons_percentage_max`; other expected checks are present. | Phase 6 migration; `Coupon` model and `CouponCreate` in `backend/app/models.py` / `schemas.py`. ORM omitted code-format and is now aligned with uppercase A-Z/0-9/underscore/hyphen validation. | Add both missing checks after catalog-based equivalence and collision review; preserve `uq_coupons_code_ci`. | No existing coupon rows per both count exports; recheck before applying. |
| Both | `coupon_redemptions` | Existing redemption fields plus `status VARCHAR(16) NOT NULL DEFAULT 'reserved'`; status and positive-discount CHECKs; unique order; FKs; coupon/user index. | Six columns; `status` absent. Zero rows. Unique order constraint, three expected FKs, and `ix_coupon_redemptions_coupon_user` exist. Both `ck_coupon_redemptions_status` and `ck_coupon_redemptions_discount_positive` are absent. | Phase 6 migration; `CouponRedemption`; `backend/app/core/coupon_service.py`; order/payment routes reserve, release, and redeem rows. | Add `status` with the expected default, then add both checks; preserve existing unique/FK/index objects. | No rows per both count exports; recheck and quiesce writes before adding. Default applies to future rows, not fabricated historical redemptions. |
| Both | `product_reviews` | Eight expected fields; rating/body checks; unique customer/product; product-created index; expected FKs. | Eight columns; expected constraints, FKs, and indexes present. Zero rows. | Phase 6 migration/model; review service/routes; `backend/tests/test_phase6_services.py`. | No repair indicated by these exports. | None reported; verify omitted type bounds and index validity before deployment. |
| Both | `order_status_events` | Six fields; allowed-status CHECK; order-created index; order cascade and actor set-null FKs. | Six columns; expected CHECK, index, and FKs present. Zero rows. | Phase 6 migration/model; order status routes/services. | No repair indicated by these exports. | None reported; verify omitted validation/index-state metadata before deployment. |
| Both | `return_requests` columns/checks | Includes nullable `rejection_reason`; status, reason-length, and details-length CHECKs; refund-ID unique; partial unique index on order where status is not rejected; status-created index and expected FKs. | 11 columns; `rejection_reason` absent. Zero rows. Status CHECK exists, but reason-length and details-length CHECKs are absent. `uq_return_requests_order` is an unconditional UNIQUE constraint/index; intended `uq_return_requests_active_order` partial index is absent. Other reported FK/index objects exist. | Phase 6 migration and `ReturnRequest` model define the nullable field, both checks, partial index; `backend/app/core/return_service.py` permits resubmission after rejection; tests cover resubmission. | Add nullable `rejection_reason` and the two checks. Create/verify the partial index, then replace the unconditional unique constraint transactionally. Preserve refund uniqueness and status-created index. | Zero rows in both exports; recheck at migration time. Replacing the unique rule changes behavior but deletes no request rows. |
| Both | `notifications` | Eight fields; category CHECK; user-created index; user cascade/order set-null FKs. | Eight columns; expected CHECK, index, and FKs present. Zero rows. | Phase 6 migration/model; notification service/routes. | No repair indicated by these exports. | None reported; verify omitted type bounds and index-state metadata. |

### Confirmed database findings

- Both labeled exports lack `wishlists` and `wishlist_items`.
- Both lack the four Phase 6 order columns and `ck_orders_subtotal_discount_nonnegative`.
- Both have `coupon_redemptions`, but no `status` column or either expected redemption CHECK.
- Both have the expected coupon columns and lower-case unique index, but lack `ck_coupons_code_format` and `ck_coupons_percentage_max`.
- Both have `return_requests` without `rejection_reason`, `ck_return_requests_reason_length`, or `ck_return_requests_details_length`; both enforce unconditional uniqueness on `order_id` instead of the intended rejected-status partial uniqueness.
- Both have the expected review, status-event, and notification columns/constraints/indexes at the exported level; all three tables are empty.
- Both exports show zero coupons, coupon redemptions, and return requests; 19 orders; three paid orders with IDs 6, 12, and 19.
- No actual-result conflict is evident for the empty tables’ missing checks/unique rules. This does not replace rechecking immediately before migration.

## Application and historical-order review

- **Historical order-creation formula:** [`backend/app/routes/orders.py`](../backend/app/routes/orders.py), `create_order`, in the latest pre-Phase 6 route (`2c985f8`, 2026-12-04; same implementation at the Phase 6 commit’s parent) initializes `total_amount = Decimal("0.00")`, sets `unit_price = Decimal(str(product.price))`, computes each `line_total = unit_price * cart_item.quantity`, and accumulates `total_amount += line_total`. It then persists `Order.total_amount = total_amount` and each matching `OrderItem.line_total`. In symbols: `total_amount = Σ(product.price × quantity)`. The historic implementation is at `2c985f8:backend/app/routes/orders.py:156-178`; the equivalent current Phase 6 loop is at `orders.py:172-188`.
- **Historical adjustments:** the historical `OrderCreate` schema in `2c985f8:backend/app/schemas.py` accepted `shipping_address` only; it had no coupon field. The historical route has no coupon, promotion, tax, shipping-fee, or other adjustment in the total calculation. It stores a shipping address but does not calculate a shipping charge. [`backend/app/models.py`](../backend/app/models.py), `Product`, exposes one `price` field, not separate list/sale prices. Thus, there was no tracked pre-Phase 6 *order-level* discount path; however, source cannot determine whether a vendor-set `Product.price` was already a markdown from some external/list price.
- **Line totals:** for the historical route, each stored `line_total` is exactly `unit_price × quantity` and contributes in full to `total_amount`. There is no later order-level deduction in that route, so it represents the full item amount at the order’s stored unit price. In the current Phase 6 route, the same line totals form the subtotal and remain pre-coupon; a coupon deduction is applied to the order total only.
- **Current Phase 6 path:** `create_order` accepts an optional coupon, computes gross subtotal `S = Σ(unit_price × quantity)`, validates/calculates discount `D`, then writes `subtotal_amount = S`, `discount_amount = D`, and `total_amount = S - D` (`orders.py:191-208`). [`backend/app/core/coupon_service.py`](../backend/app/core/coupon_service.py), `calculate_coupon_discount`, supports fixed and percentage discounts and returns a cent-rounded discount. The route creates a `CouponRedemption` with `status="reserved"` in the same order transaction (`orders.py:249-257`); this is a reservation, not yet a completed redemption. After successful payment verification, [`backend/app/routes/payments.py`](../backend/app/routes/payments.py) calls `redeem_coupon_for_order`, changing the reservation to `redeemed` (`payments.py:255-268`; `coupon_service.py:134-142`). The tracked historical pre-Phase 6 route created no coupon-redemption records.
- **Historical-discount conclusion:** repository search found one production `Order(...)` creation path: `create_order` in `backend/app/routes/orders.py`; test fixtures are not runtime paths. The reviewed tracked pre-Phase 6 path could not store an order-level coupon-discounted `total_amount`; the current Phase 6 path can. All 19 exported order timestamps precede the Phase 6 commit timestamp, but timestamps and Git history do not prove which code was deployed or exclude manual/import writes or an untracked implementation.
- **Backfill conclusion:** for orders confirmed to have been created through the historical route, `subtotal_amount = total_amount` and `discount_amount = 0` follow directly from its calculation and persisted line items. Do not apply that conclusion to all historical rows until their provenance is confirmed and the item preflight verifies, for each order, that it has items, `SUM(line_total) = total_amount`, and every `line_total = quantity × unit_price`. These checks must include paid order IDs 6, 12, and 19. Any mismatch, missing item, unverified alternate write path, or unresolved pricing adjustment blocks backfill. Matching totals alone cannot rule out manually changed totals or an external adjustment.
- Static corrections now align `Order` and `Coupon` SQLAlchemy metadata with the database CHECK contracts. Pydantic coupon validation also uses the matching uppercase character set and 3–32 length contract.
- `backend/tests/test_phase6_services.py` exercises coupon lifecycle and return resubmission against in-memory SQLite metadata. It does not validate these PostgreSQL exports or migrations.

## Repair migration review

**Migration:** [`2026_12_08_reconcile_phase5_phase6_schema.sql`](../backend/migrations/2026_12_08_reconcile_phase5_phase6_schema.sql). It remains unexecuted and no database was connected to or modified.

The corrected reconciliation migration is transactional (`BEGIN`/`COMMIT`), uses PostgreSQL statements supported in pgAdmin (no psql meta-commands), takes exclusive locks on the affected existing tables, and fails with `RAISE EXCEPTION` on failed gates. It defaults to `marketnest_reconciliation_test`; schema-only execution keeps the source-provenance marker at `NO`, historical backfill requires a separate explicit marker, and the original database has its own approval gate. Catalog-based object reconciliation is used; mismatches that cannot be proven equivalent are intended to abort rather than be silently skipped.

### Changes included

- Creates `wishlists` and `wishlist_items` if absent, with serial primary keys, the Phase 5 foreign keys and delete actions, name/product checks, unique wishlist/product constraint, and required indexes including the case-insensitive and one-default partial indexes.
- Adds the four missing `orders` columns with Phase 6 types; in schema-only mode the accounting columns remain nullable with no default, and only the separately approved backfill sets defaults and NOT NULL. The backfill changes only `subtotal_amount`, `discount_amount`, and `coupon_code`; it never assigns `delivered_at`.
- Adds `coupon_redemptions.status` with the ORM/migration default and adds the missing status/positive-discount checks. If `status` is absent while redemption rows exist, it aborts rather than assigning a fabricated historical state.
- Adds the two missing coupon checks while preserving and validating the existing `uq_coupons_code_ci` index.
- Adds nullable `return_requests.rejection_reason` and the missing reason/details checks. It builds/verifies the intended partial unique index before replacing only the confirmed unconditional `uq_return_requests_order` uniqueness. It leaves the other return constraints/indexes intact.
- Verifies the current matching coupon index and required wishlist/return indexes by table, keys, predicate, access method, and validity. It does not recreate `product_reviews`, `order_status_events`, or `notifications`.

### Historical-data gates and preservation

Before any accounting backfill, the static-corrected migration requires:

1. The connected database name to match the explicit target setting. The default target is the disposable database; the original additionally requires a separate approval marker.
2. The operator to change the legacy-source marker from `NO` to `YES` only after independently confirming the historical orders came from the tracked pre-Phase 6 route and that there were no alternate imports/manual changes or external order-level adjustments. This marker is not inferred from `coupon_redemptions`.
3. Every existing order to have at least one item.
4. For every order, `SUM(order_items.line_total) = orders.total_amount`.
5. For every order, `SUM(order_items.quantity * order_items.unit_price) = orders.total_amount`, plus every individual line total to equal quantity times unit price.
6. Any existing accounting columns to contain only default/legacy-compatible values: no nonzero discount or recorded coupon code, and subtotal either default zero or already equal to the reconciled item sum.
7. The order and item tables to remain locked during these checks and the transaction.

If any check fails, the transaction aborts. The backfill assigns `subtotal_amount` from the reconciled item sum, `discount_amount = 0`, and `coupon_code = NULL`; it never updates `total_amount`, status, payment status, or `order_items`. A temporary pre-migration snapshot is compared before commit. The three paid orders (IDs 6, 12, and 19) are included in these all-order checks. No coupon redemption or historical payment rows are created.

### Review findings, uncertainty, and test readiness

- The order backfill is conditional on deployment/data provenance. Matching both item aggregates is necessary but does not independently prove there were no out-of-band adjustments. If provenance is not approved, do not set the marker to `YES`; the schema-only path remains separate.
- Unlike the existing Phase 6 migration's unconditional `UPDATE orders SET subtotal_amount = total_amount`, the reconciliation migration validates every order and item aggregate before backfilling, rejects ambiguous preexisting accounting values, and snapshots totals/statuses for an in-transaction postcheck.
- The original export still lacks an independently captured database-identity result. The migration's default target protects against accidentally aiming at the original; production use needs a separately reviewed target/approval change after identity verification.
- The exported column audit lacks precision/scale and sequence metadata. The migration now includes numeric, column, wishlist, sequence, and catalog-object checks, but the full remaining preflight must still be executed and reviewed on the authorized disposable database before the migration itself is run.
- Existing partially defined wishlist tables with missing or incompatible required columns fail closed before wishlist DDL; they are not dropped or recreated. Same-name conflicting constraints/indexes also abort.
- `Order` and `Coupon` SQLAlchemy metadata have been aligned with `ck_orders_subtotal_discount_nonnegative` and `ck_coupons_code_format`. Pydantic coupon validation now matches the uppercase permitted-character set and length range.
- The migration has not been parsed or executed by PostgreSQL and has not been
  tested against any database. Static regression tests do not establish server
  behavior. The schema-only mode leaves accounting columns nullable, while the
  application ORM expects them non-null; do not run the application against
  that intermediate schema. Expression/index equivalence and PostgreSQL
  preflight/runtime behavior remain unresolved, so this state is **not ready
  for disposable execution**. Original-database execution remains blocked by
  its separate approval gate and fresh-backup requirement.

## Preflight and post-migration queries

The following queries are proposals only; they have not been executed. Export the order mismatch query before authorizing any subtotal backfill. It must return **zero rows**.

```sql
-- Confirm the actual target before any operator-controlled migration.
SELECT current_database() AS database_name, current_schema() AS schema_name;

-- Check legacy order accounting against persisted item totals.
SELECT o.id, o.total_amount,
       COUNT(oi.id) AS item_count,
       SUM(oi.line_total) AS item_line_total,
       SUM(oi.quantity::numeric * oi.unit_price) AS quantity_price_total,
       o.status, o.payment_status
FROM public.orders o
LEFT JOIN public.order_items oi ON oi.order_id = o.id
GROUP BY o.id, o.total_amount, o.status, o.payment_status
HAVING COUNT(oi.id) = 0
    OR o.total_amount IS DISTINCT FROM SUM(oi.line_total)
    OR o.total_amount IS DISTINCT FROM
       SUM(oi.quantity::numeric * oi.unit_price)
    OR COUNT(oi.id) FILTER (
        WHERE oi.line_total IS DISTINCT FROM
              oi.quantity::numeric * oi.unit_price
    ) > 0
ORDER BY o.id;
```

After an approved disposable test, capture and compare these outputs against the saved baseline:

```sql
-- Critical counts and order totals; compare with the pre-migration export.
SELECT COUNT(*) AS order_count,
       COALESCE(SUM(total_amount), 0) AS total_amount_sum,
       COUNT(*) FILTER (WHERE payment_status = 'paid') AS paid_count,
       COUNT(*) FILTER (
           WHERE id IN (6, 12, 19)
             AND (payment_status <> 'paid' OR status <> 'pending')
       ) AS changed_paid_order_states
FROM public.orders;

-- Required constraints (inspect definitions, not only names).
SELECT t.relname AS table_name, c.conname, c.contype,
       pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname IN (
      'orders', 'coupons', 'coupon_redemptions', 'return_requests',
      'product_reviews', 'order_status_events', 'notifications',
      'wishlists', 'wishlist_items'
  )
ORDER BY t.relname, c.conname;

-- Verify indexes and the partial return predicate.
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
      'orders', 'coupons', 'coupon_redemptions', 'return_requests',
      'product_reviews', 'order_status_events', 'notifications',
      'wishlists', 'wishlist_items'
  )
ORDER BY tablename, indexname;
```

Also verify exact per-order `total_amount` equality against the baseline, order and table counts, sequences/defaults, nullable/type bounds, constraint validation state, and index validity/readiness. The aggregate query alone is not proof that every historical total stayed unchanged.

## Missing original-database evidence and next actions

1. Export an original identity result (`current_database()`, schema) to tie the `results/original/` exports to `marketnest_db`.
2. Export full column metadata for both targets, including `udt_name`, character maximum length, numeric precision/scale, identity/generated properties, and sequence ownership.
3. Export constraint validation/deferrability and index validity/readiness if those must be certified for deployment.
4. Export per-order item-total comparisons for both databases. The current order exports prove that IDs, totals, statuses, and timestamps match across the two labeled snapshots, but do not prove the subtotal backfill precondition.
5. Review the corrected fail-closed migration and approve the legacy subtotal interpretation. The migration should leave all existing `total_amount` values and payment/order statuses unchanged.
6. Review the corrected migration and its fail-closed gates. After identity,
   backup, and structural/data preflights, a controlled disposable schema-only
   test may proceed with provenance approval still `NO`. Any later historical
   backfill requires separate provenance approval. Obtain fresh backup and
   separate explicit approval before any change to `marketnest_db`.

**At the time of this static review, no SQL was executed; no migration or rollback was run; no database was modified; and no files were staged, committed, or pushed. PostgreSQL runtime behavior remains to be verified only by an authorized disposable-database test.**

## Remaining order-item evidence and subtotal safety

The actual SQLAlchemy model in `backend/app/models.py` defines:

- Table: `order_items`.
- Order link: `order_id INTEGER NOT NULL REFERENCES orders(id)`; the model does not specify an `ON DELETE` action.
- `quantity INTEGER NOT NULL`.
- `unit_price NUMERIC(10,2) NOT NULL`.
- `line_total NUMERIC(10,2) NOT NULL`.

The pre-Phase 6 order-creation implementation computed each line as `unit_price * quantity`, accumulated those line totals into `orders.total_amount`, and persisted the same `line_total` on each `OrderItem`. This supports the *historical source-code calculation* but does not prove which revision was deployed or that rows were never edited/imported by another path. The current audit files contain no per-order line-item sums.

The historical `subtotal_amount = total_amount`, `discount_amount = 0`, `coupon_code = NULL` backfill is safe only when all of the following hold:

1. The target database is confirmed by the identity query and its order records/IDs still match the audited 19-order baseline.
2. The operator confirms the pre-Phase 6 no-coupon order implementation was the code deployed for those orders, with no alternate import/admin write path, tax/shipping/fee or manual adjustment changing the total semantics.
3. The two order-result queries in the SQL file show every order has at least one item; `total_amount` equals `SUM(order_items.line_total)`; and every line’s `line_total` equals `quantity * unit_price`. These checks must include paid order IDs 6, 12, and 19. Any mismatch or missing item blocks the backfill pending explicit adjudication.
4. The migration rechecks/locks this state transactionally, does not overwrite non-default accounting values, and never updates `total_amount`, payment status, or order status. It leaves `delivered_at` NULL because no delivery date is established by this evidence.

Matching totals alone do not prove the absence of an external discount or another pricing adjustment. The old application source and empty coupon/redemption tables are supporting evidence, not proof of deployed history; if deployment provenance or pricing semantics cannot be confirmed, do not infer `discount_amount = 0`.

## Read-only remaining-preflight SQL

Created [`phase5_phase6_remaining_preflight.sql`](../database/schema-audit/queries/phase5_phase6_remaining_preflight.sql). It contains seven `SELECT` statements only:

1. Database and current-schema identity.
2. Full public column metadata, including underlying type, bounds/precision, defaults, nullability, identity/generated properties.
3. Owned serial/identity sequences and sequence settings.
4. Constraint definitions, FK targets/actions, validation, and deferrability.
5. Index definitions, predicates/expressions, validity/readiness, and backing constraints.
6. Per-order totals with `order_id`, `order_total`, calculated item total, difference, payment/order status, item count, quantity-price total, and line-calculation mismatch count.
7. An exception-only result identifying orders with no items, order/item total differences, or line totals inconsistent with quantity times unit price.

The SQL uses the audited `public` schema and actual model names (`orders`, `order_items`, `line_total`, `quantity`, `unit_price`). It does not select shipping addresses, customer emails, provider payment IDs, credentials, or secrets.

### Operator execution instructions

1. Open a separate pgAdmin Query Tool connection to `marketnest_reconciliation_test`. Run the identity `SELECT` first and stop if it does not return that exact database name.
2. Execute each `SELECT` in the file separately; this keeps the seven result sets identifiable. Do not execute any migration or rollback.
3. Export each result set with headers and a `disposable` label, especially the per-order comparison and exception-only results. The exception-only result must be empty before considering the legacy subtotal backfill.
4. Only when planning a separate original-database deployment, repeat against
   `marketnest_db` and independently verify its identity. Do not infer the
   original target from its folder name.
5. Save results under `database/schema-audit/results/disposable/` and, only for
   separately approved original-target preparation,
   `database/schema-audit/results/original/` with distinct query-specific
   filenames. Do not include additional columns containing PII or secrets.
6. Compare outputs and retain the order baseline. The disposable schema-only
   path may be tested with the provenance marker left at `NO`; any historical
   backfill requires separate provenance confirmation and a separate standalone
   invocation with the marker set to `YES`.
