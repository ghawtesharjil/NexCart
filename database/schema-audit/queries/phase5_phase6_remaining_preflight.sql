-- Read-only Phase 5/6 reconciliation preflight.
-- Run separately against each database. This file contains SELECT statements only.
-- It returns schema metadata and order amounts/statuses, never customer PII,
-- shipping addresses, provider payment IDs, credentials, or secrets.

-- 1. Confirm which database and schema this result set came from.
SELECT
    current_database() AS database_name,
    current_schema() AS current_schema;

-- 2. Full column metadata for Phase 5/6 objects and referenced key tables.
SELECT
    c.table_schema,
    c.table_name,
    c.ordinal_position,
    c.column_name,
    c.data_type,
    c.udt_name,
    c.character_maximum_length,
    c.numeric_precision,
    c.numeric_scale,
    c.datetime_precision,
    c.is_nullable,
    c.column_default,
    c.is_identity,
    c.identity_generation,
    c.is_generated,
    c.generation_expression
FROM information_schema.columns AS c
WHERE c.table_schema = 'public'
  AND c.table_name IN (
      'users',
      'products',
      'orders',
      'order_items',
      'payment_refunds',
      'wishlists',
      'wishlist_items',
      'product_reviews',
      'coupons',
      'coupon_redemptions',
      'order_status_events',
      'return_requests',
      'notifications'
  )
ORDER BY c.table_schema, c.table_name, c.ordinal_position;

-- 3. Sequence ownership and sequence settings for relevant serial/identity columns.
SELECT
    table_ns.nspname AS table_schema,
    table_rel.relname AS table_name,
    table_col.attname AS column_name,
    sequence_ns.nspname AS sequence_schema,
    sequence_rel.relname AS sequence_name,
    dependency.deptype AS ownership_dependency,
    sequence_info.data_type AS sequence_data_type,
    sequence_info.start_value,
    sequence_info.min_value,
    sequence_info.max_value,
    sequence_info.increment_by,
    sequence_info.cycle,
    sequence_info.cache_size,
    sequence_info.last_value
FROM pg_class AS sequence_rel
JOIN pg_namespace AS sequence_ns
  ON sequence_ns.oid = sequence_rel.relnamespace
JOIN pg_depend AS dependency
  ON dependency.classid = 'pg_class'::regclass
 AND dependency.objid = sequence_rel.oid
 AND dependency.objsubid = 0
 AND dependency.refclassid = 'pg_class'::regclass
 AND dependency.deptype IN ('a', 'i')
JOIN pg_class AS table_rel
  ON table_rel.oid = dependency.refobjid
JOIN pg_namespace AS table_ns
  ON table_ns.oid = table_rel.relnamespace
JOIN pg_attribute AS table_col
  ON table_col.attrelid = table_rel.oid
 AND table_col.attnum = dependency.refobjsubid
 AND NOT table_col.attisdropped
LEFT JOIN pg_sequences AS sequence_info
  ON sequence_info.schemaname = sequence_ns.nspname
 AND sequence_info.sequencename = sequence_rel.relname
WHERE sequence_rel.relkind = 'S'
  AND table_ns.nspname = 'public'
  AND table_rel.relname IN (
      'users',
      'products',
      'orders',
      'order_items',
      'payment_refunds',
      'wishlists',
      'wishlist_items',
      'product_reviews',
      'coupons',
      'coupon_redemptions',
      'order_status_events',
      'return_requests',
      'notifications'
  )
ORDER BY table_ns.nspname, table_rel.relname, table_col.attnum;

-- 4. Constraint definitions, FK targets/actions, validation and deferrability.
SELECT
    table_ns.nspname AS table_schema,
    table_rel.relname AS table_name,
    constraint_info.conname AS constraint_name,
    CASE constraint_info.contype
        WHEN 'c' THEN 'CHECK'
        WHEN 'f' THEN 'FOREIGN KEY'
        WHEN 'p' THEN 'PRIMARY KEY'
        WHEN 'u' THEN 'UNIQUE'
        WHEN 'x' THEN 'EXCLUSION'
        ELSE constraint_info.contype::text
    END AS constraint_type,
    pg_get_constraintdef(constraint_info.oid, true) AS definition,
    referenced_ns.nspname AS referenced_schema,
    referenced_rel.relname AS referenced_table,
    constraint_info.convalidated AS is_validated,
    constraint_info.condeferrable AS is_deferrable,
    constraint_info.condeferred AS initially_deferred,
    CASE constraint_info.confupdtype
        WHEN 'a' THEN 'NO ACTION'
        WHEN 'r' THEN 'RESTRICT'
        WHEN 'c' THEN 'CASCADE'
        WHEN 'n' THEN 'SET NULL'
        WHEN 'd' THEN 'SET DEFAULT'
        ELSE NULL
    END AS foreign_key_on_update,
    CASE constraint_info.confdeltype
        WHEN 'a' THEN 'NO ACTION'
        WHEN 'r' THEN 'RESTRICT'
        WHEN 'c' THEN 'CASCADE'
        WHEN 'n' THEN 'SET NULL'
        WHEN 'd' THEN 'SET DEFAULT'
        ELSE NULL
    END AS foreign_key_on_delete
FROM pg_constraint AS constraint_info
JOIN pg_class AS table_rel
  ON table_rel.oid = constraint_info.conrelid
JOIN pg_namespace AS table_ns
  ON table_ns.oid = table_rel.relnamespace
LEFT JOIN pg_class AS referenced_rel
  ON referenced_rel.oid = constraint_info.confrelid
LEFT JOIN pg_namespace AS referenced_ns
  ON referenced_ns.oid = referenced_rel.relnamespace
WHERE table_ns.nspname = 'public'
  AND table_rel.relname IN (
      'users',
      'products',
      'orders',
      'order_items',
      'payment_refunds',
      'wishlists',
      'wishlist_items',
      'product_reviews',
      'coupons',
      'coupon_redemptions',
      'order_status_events',
      'return_requests',
      'notifications'
  )
ORDER BY table_ns.nspname, table_rel.relname, constraint_info.conname;

-- 5. Index definitions, predicates/expressions, validity/readiness and backing constraints.
SELECT
    table_ns.nspname AS table_schema,
    table_rel.relname AS table_name,
    index_ns.nspname AS index_schema,
    index_rel.relname AS index_name,
    pg_get_indexdef(index_info.indexrelid) AS index_definition,
    index_info.indisunique AS is_unique,
    index_info.indisprimary AS is_primary,
    index_info.indisvalid AS is_valid,
    index_info.indisready AS is_ready,
    index_info.indislive AS is_live,
    pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate,
    pg_get_expr(index_info.indexprs, index_info.indrelid) AS expressions,
    backing_constraint.conname AS backing_constraint_name
FROM pg_index AS index_info
JOIN pg_class AS table_rel
  ON table_rel.oid = index_info.indrelid
JOIN pg_namespace AS table_ns
  ON table_ns.oid = table_rel.relnamespace
JOIN pg_class AS index_rel
  ON index_rel.oid = index_info.indexrelid
JOIN pg_namespace AS index_ns
  ON index_ns.oid = index_rel.relnamespace
LEFT JOIN pg_constraint AS backing_constraint
  ON backing_constraint.conindid = index_info.indexrelid
WHERE table_ns.nspname = 'public'
  AND table_rel.relname IN (
      'users',
      'products',
      'orders',
      'order_items',
      'payment_refunds',
      'wishlists',
      'wishlist_items',
      'product_reviews',
      'coupons',
      'coupon_redemptions',
      'order_status_events',
      'return_requests',
      'notifications'
  )
ORDER BY table_ns.nspname, table_rel.relname, index_rel.relname;

-- 6. Per-order totals. The item total is the sum of persisted line_total values.
-- The second total independently recomputes quantity * unit_price.
WITH item_totals AS (
    SELECT
        item.order_id,
        COUNT(*) AS item_count,
        SUM(item.line_total) AS calculated_item_total,
        SUM(item.quantity::numeric * item.unit_price) AS quantity_price_total,
        COUNT(*) FILTER (
            WHERE item.line_total IS DISTINCT FROM
                  item.quantity::numeric * item.unit_price
        ) AS line_calculation_mismatch_count
    FROM public.order_items AS item
    GROUP BY item.order_id
)
SELECT
    orders.id AS order_id,
    orders.total_amount AS order_total,
    COALESCE(item_totals.calculated_item_total, 0::numeric)
        AS calculated_item_total,
    orders.total_amount
        - COALESCE(item_totals.calculated_item_total, 0::numeric)
        AS difference,
    orders.payment_status,
    orders.status AS order_status,
    COALESCE(item_totals.item_count, 0) AS item_count,
    COALESCE(item_totals.quantity_price_total, 0::numeric)
        AS quantity_price_total,
    COALESCE(item_totals.line_calculation_mismatch_count, 0)
        AS line_calculation_mismatch_count
FROM public.orders AS orders
LEFT JOIN item_totals
  ON item_totals.order_id = orders.id
ORDER BY orders.id;

-- 7. Explicit exceptions: orders with no items, order/item total differences,
-- or any persisted line_total that differs from quantity * unit_price.
WITH item_totals AS (
    SELECT
        item.order_id,
        COUNT(*) AS item_count,
        SUM(item.line_total) AS calculated_item_total,
        COUNT(*) FILTER (
            WHERE item.line_total IS DISTINCT FROM
                  item.quantity::numeric * item.unit_price
        ) AS line_calculation_mismatch_count
    FROM public.order_items AS item
    GROUP BY item.order_id
)
SELECT
    orders.id AS order_id,
    orders.total_amount AS order_total,
    COALESCE(item_totals.calculated_item_total, 0::numeric)
        AS calculated_item_total,
    orders.total_amount
        - COALESCE(item_totals.calculated_item_total, 0::numeric)
        AS difference,
    orders.payment_status,
    orders.status AS order_status,
    COALESCE(item_totals.item_count, 0) AS item_count,
    COALESCE(item_totals.line_calculation_mismatch_count, 0)
        AS line_calculation_mismatch_count,
    CASE
        WHEN COALESCE(item_totals.item_count, 0) = 0
            THEN 'order_has_no_items'
        WHEN orders.total_amount IS DISTINCT FROM item_totals.calculated_item_total
            THEN 'order_total_differs_from_item_total'
        WHEN COALESCE(item_totals.line_calculation_mismatch_count, 0) > 0
            THEN 'line_total_differs_from_quantity_times_unit_price'
    END AS discrepancy
FROM public.orders AS orders
LEFT JOIN item_totals
  ON item_totals.order_id = orders.id
WHERE COALESCE(item_totals.item_count, 0) = 0
   OR orders.total_amount IS DISTINCT FROM
      COALESCE(item_totals.calculated_item_total, 0::numeric)
   OR COALESCE(item_totals.line_calculation_mismatch_count, 0) > 0
ORDER BY orders.id;
