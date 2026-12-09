-- Minimal additive schema support for customer registration, catalog, cart,
-- coupon-free order creation, and viewing newly created orders.
--
-- This is intentionally separate from the Phase 5/6 reconciliation migration.
-- It does not create or alter supporting tables, constraints, or indexes and
-- does not backfill or update any order row. Run this complete file as one
-- transaction only against marketnest_reconciliation_test.

BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $database_guard$
BEGIN
    IF current_database() IS DISTINCT FROM 'marketnest_reconciliation_test' THEN
        RAISE EXCEPTION
            'Wrong database: connected to %, expected marketnest_reconciliation_test',
            current_database();
    END IF;
END;
$database_guard$;

-- Pre-migration verification. Save these results for comparison with the
-- post-migration queries below. Missing order accounting columns are expected.
SELECT current_database() AS database_name,
       current_schemas(FALSE) AS active_schemas;

SELECT required.table_name,
       to_regclass(format('public.%I', required.table_name)) IS NOT NULL
           AS table_exists
FROM (VALUES
    ('users'),
    ('products'),
    ('carts'),
    ('cart_items'),
    ('orders'),
    ('order_items'),
    ('order_status_events'),
    ('notifications')
) AS required(table_name)
ORDER BY required.table_name;

SELECT id, total_amount, status, payment_status, created_at, updated_at
FROM public.orders
ORDER BY id;

SELECT required.column_name,
       c.data_type,
       c.character_maximum_length,
       c.numeric_precision,
       c.numeric_scale,
       c.is_nullable
FROM (VALUES
    ('subtotal_amount'),
    ('discount_amount'),
    ('coupon_code'),
    ('delivered_at')
) AS required(column_name)
LEFT JOIN information_schema.columns AS c
    ON c.table_schema = 'public'
    AND c.table_name = 'orders'
    AND c.column_name = required.column_name
ORDER BY required.column_name;

-- Verify existing MVP dependencies before adding only the four missing
-- orders columns. Existing accounting columns must have the mapped type;
-- coupon_code and delivered_at must allow NULL for a no-coupon, undelivered
-- order. Accounting columns are added nullable, with no default, so existing
-- historical rows receive no invented values.
DO $mvp_schema$
DECLARE
    required_relation TEXT;
    required_column RECORD;
    existing_column RECORD;
BEGIN
    IF current_database() IS DISTINCT FROM 'marketnest_reconciliation_test' THEN
        RAISE EXCEPTION
            'Wrong database: connected to %, expected marketnest_reconciliation_test',
            current_database();
    END IF;

    FOREACH required_relation IN ARRAY ARRAY[
        'users',
        'products',
        'carts',
        'cart_items',
        'orders',
        'order_items',
        'order_status_events',
        'notifications'
    ] LOOP
        IF to_regclass(format('public.%I', required_relation)) IS NULL THEN
            RAISE EXCEPTION
                'Required MVP table public.% is missing',
                required_relation;
        END IF;
    END LOOP;

    FOR required_column IN
        SELECT *
        FROM (VALUES
            ('users', 'id'),
            ('users', 'full_name'),
            ('users', 'email'),
            ('users', 'hashed_password'),
            ('users', 'role'),
            ('users', 'is_active'),
            ('users', 'vendor_status'),
            ('users', 'created_at'),
            ('products', 'id'),
            ('products', 'name'),
            ('products', 'description'),
            ('products', 'price'),
            ('products', 'stock'),
            ('products', 'category'),
            ('products', 'image_url'),
            ('products', 'image_public_id'),
            ('products', 'vendor_id'),
            ('carts', 'id'),
            ('carts', 'user_id'),
            ('carts', 'created_at'),
            ('carts', 'updated_at'),
            ('cart_items', 'id'),
            ('cart_items', 'cart_id'),
            ('cart_items', 'product_id'),
            ('cart_items', 'quantity'),
            ('orders', 'id'),
            ('orders', 'user_id'),
            ('orders', 'shipping_address'),
            ('orders', 'total_amount'),
            ('orders', 'status'),
            ('orders', 'payment_status'),
            ('orders', 'created_at'),
            ('orders', 'updated_at'),
            ('orders', 'razorpay_order_id'),
            ('orders', 'razorpay_payment_id'),
            ('order_items', 'id'),
            ('order_items', 'order_id'),
            ('order_items', 'product_id'),
            ('order_items', 'product_name'),
            ('order_items', 'quantity'),
            ('order_items', 'unit_price'),
            ('order_items', 'line_total'),
            ('order_status_events', 'id'),
            ('order_status_events', 'order_id'),
            ('order_status_events', 'previous_status'),
            ('order_status_events', 'new_status'),
            ('order_status_events', 'actor_user_id'),
            ('order_status_events', 'created_at'),
            ('notifications', 'id'),
            ('notifications', 'user_id'),
            ('notifications', 'category'),
            ('notifications', 'title'),
            ('notifications', 'body'),
            ('notifications', 'order_id'),
            ('notifications', 'created_at'),
            ('notifications', 'read_at')
        ) AS required(table_name, column_name)
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM information_schema.columns AS c
            WHERE c.table_schema = 'public'
            AND c.table_name = required_column.table_name
            AND c.column_name = required_column.column_name
        ) THEN
            RAISE EXCEPTION
                'Required MVP column public.%.% is missing',
                required_column.table_name,
                required_column.column_name;
        END IF;
    END LOOP;

    FOR required_column IN
        SELECT *
        FROM (VALUES
            ('subtotal_amount', 'numeric', NULL::INTEGER, 10, 2, FALSE),
            ('discount_amount', 'numeric', NULL::INTEGER, 10, 2, FALSE),
            ('coupon_code', 'character varying', 32, NULL::INTEGER, NULL::INTEGER, TRUE),
            ('delivered_at', 'timestamp with time zone', NULL::INTEGER, NULL::INTEGER, NULL::INTEGER, TRUE)
        ) AS required(
            column_name,
            data_type,
            character_length,
            numeric_precision,
            numeric_scale,
            must_be_nullable
        )
    LOOP
        SELECT c.data_type AS data_type,
               c.character_maximum_length::INTEGER AS character_length,
               c.numeric_precision::INTEGER AS numeric_precision,
               c.numeric_scale::INTEGER AS numeric_scale,
               c.is_nullable
        INTO existing_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
        AND c.table_name = 'orders'
        AND c.column_name = required_column.column_name;

        IF FOUND THEN
            IF (
                existing_column.data_type IS DISTINCT FROM required_column.data_type
                OR existing_column.character_length
                    IS DISTINCT FROM required_column.character_length
                OR existing_column.numeric_precision
                    IS DISTINCT FROM required_column.numeric_precision
                OR existing_column.numeric_scale
                    IS DISTINCT FROM required_column.numeric_scale
                OR (
                    required_column.must_be_nullable
                    AND existing_column.is_nullable IS DISTINCT FROM 'YES'
                )
            ) THEN
                RAISE EXCEPTION
                    'Existing public.orders.% has an incompatible type or nullability',
                    required_column.column_name;
            END IF;
        END IF;
    END LOOP;

    ALTER TABLE public.orders
        ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL;
    ALTER TABLE public.orders
        ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL;
    ALTER TABLE public.orders
        ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32) NULL;
    ALTER TABLE public.orders
        ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;
END;
$mvp_schema$;

COMMIT;

-- Post-migration verification. Compare the order rows with the saved
-- pre-migration result; this migration must not change any of these values.
SELECT current_database() AS database_name,
       current_schemas(FALSE) AS active_schemas;

SELECT column_name,
       data_type,
       character_maximum_length,
       numeric_precision,
       numeric_scale,
       is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
AND table_name = 'orders'
AND column_name IN (
    'subtotal_amount',
    'discount_amount',
    'coupon_code',
    'delivered_at'
)
ORDER BY column_name;

SELECT id, total_amount, status, payment_status, created_at, updated_at
FROM public.orders
ORDER BY id;

-- After placing a coupon-free test order, inspect the newest rows. A new
-- order should have subtotal_amount = total_amount, discount_amount = 0,
-- coupon_code IS NULL, and pending order/payment statuses.
SELECT id,
       subtotal_amount,
       discount_amount,
       coupon_code,
       total_amount,
       status,
       payment_status
FROM public.orders
ORDER BY id DESC
LIMIT 10;
