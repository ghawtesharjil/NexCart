-- Repair only the missing nullable columns required by customer order and
-- return history. This migration does not update or delete existing rows.

BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $preflight$
DECLARE
    expected_column RECORD;
    existing_column RECORD;
BEGIN
    IF current_database() IS DISTINCT FROM 'marketnest_db' THEN
        RAISE EXCEPTION
            'Wrong database: connected to %, expected marketnest_db',
            current_database();
    END IF;

    IF to_regclass('public.orders') IS NULL
    OR to_regclass('public.return_requests') IS NULL THEN
        RAISE EXCEPTION
            'Required public.orders or public.return_requests table is missing';
    END IF;

    FOR expected_column IN
        SELECT *
        FROM (VALUES
            ('orders', 'subtotal_amount', 'numeric', NULL::INTEGER, 10, 2),
            ('orders', 'discount_amount', 'numeric', NULL::INTEGER, 10, 2),
            ('orders', 'coupon_code', 'character varying', 32, NULL::INTEGER, NULL::INTEGER),
            ('orders', 'delivered_at', 'timestamp with time zone', NULL::INTEGER, NULL::INTEGER, NULL::INTEGER),
            ('return_requests', 'rejection_reason', 'text', NULL::INTEGER, NULL::INTEGER, NULL::INTEGER)
        ) AS required(
            table_name,
            column_name,
            data_type,
            character_length,
            numeric_precision,
            numeric_scale
        )
    LOOP
        SELECT
            c.data_type,
            c.character_maximum_length::INTEGER AS character_length,
            c.numeric_precision::INTEGER AS numeric_precision,
            c.numeric_scale::INTEGER AS numeric_scale,
            c.is_nullable
        INTO existing_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
        AND c.table_name = expected_column.table_name
        AND c.column_name = expected_column.column_name;

        IF FOUND THEN
            IF existing_column.data_type IS DISTINCT FROM expected_column.data_type
            OR existing_column.character_length
                IS DISTINCT FROM expected_column.character_length
            OR existing_column.numeric_precision
                IS DISTINCT FROM expected_column.numeric_precision
            OR existing_column.numeric_scale
                IS DISTINCT FROM expected_column.numeric_scale
            OR existing_column.is_nullable IS DISTINCT FROM 'YES' THEN
                RAISE EXCEPTION
                    'Existing public.%.% has an incompatible type or nullability',
                    expected_column.table_name,
                    expected_column.column_name;
            END IF;
        END IF;
    END LOOP;
END;
$preflight$;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32) NULL;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;
ALTER TABLE public.return_requests
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

DO $verify$
DECLARE
    expected_column RECORD;
    actual_column RECORD;
BEGIN
    FOR expected_column IN
        SELECT *
        FROM (VALUES
            ('orders', 'subtotal_amount', 'numeric', NULL::INTEGER, 10, 2),
            ('orders', 'discount_amount', 'numeric', NULL::INTEGER, 10, 2),
            ('orders', 'coupon_code', 'character varying', 32, NULL::INTEGER, NULL::INTEGER),
            ('orders', 'delivered_at', 'timestamp with time zone', NULL::INTEGER, NULL::INTEGER, NULL::INTEGER),
            ('return_requests', 'rejection_reason', 'text', NULL::INTEGER, NULL::INTEGER, NULL::INTEGER)
        ) AS required(
            table_name,
            column_name,
            data_type,
            character_length,
            numeric_precision,
            numeric_scale
        )
    LOOP
        SELECT
            c.data_type,
            c.character_maximum_length::INTEGER AS character_length,
            c.numeric_precision::INTEGER AS numeric_precision,
            c.numeric_scale::INTEGER AS numeric_scale,
            c.is_nullable
        INTO actual_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
        AND c.table_name = expected_column.table_name
        AND c.column_name = expected_column.column_name;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Post-migration contract failed for public.%.%',
                expected_column.table_name,
                expected_column.column_name;
        END IF;

        IF actual_column.data_type IS DISTINCT FROM expected_column.data_type
        OR actual_column.character_length
            IS DISTINCT FROM expected_column.character_length
        OR actual_column.numeric_precision
            IS DISTINCT FROM expected_column.numeric_precision
        OR actual_column.numeric_scale
            IS DISTINCT FROM expected_column.numeric_scale
        OR actual_column.is_nullable IS DISTINCT FROM 'YES' THEN
            RAISE EXCEPTION
                'Post-migration contract failed for public.%.%',
                expected_column.table_name,
                expected_column.column_name;
        END IF;
    END LOOP;
END;
$verify$;

COMMIT;
