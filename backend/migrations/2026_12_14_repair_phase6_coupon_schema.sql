-- Repair only the coupon redemption status column and order accounting check.
-- Run in one transaction. If redemption rows exist without status, historical
-- status cannot be inferred safely and this migration stops without changes.

BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $repair$
DECLARE
    expected_order_column RECORD;
    actual_order_column RECORD;
    redemption_count BIGINT;
    status_column RECORD;
    normalized_default TEXT;
    constraint_oid OID;
    constraint_definition TEXT;
    normalized_constraint_definition TEXT;
    constraint_is_validated BOOLEAN;
    status_constraint_definition TEXT;
    status_constraint_is_validated BOOLEAN;
BEGIN
    IF to_regclass('public.orders') IS NULL
    OR to_regclass('public.coupon_redemptions') IS NULL THEN
        RAISE EXCEPTION
            'Required public.orders or public.coupon_redemptions table is missing';
    END IF;

    LOCK TABLE public.orders, public.coupon_redemptions
        IN ACCESS EXCLUSIVE MODE;

    FOR expected_order_column IN
        SELECT *
        FROM (VALUES
            ('subtotal_amount', 'numeric', 10, 2),
            ('discount_amount', 'numeric', 10, 2)
        ) AS required(column_name, data_type, numeric_precision, numeric_scale)
    LOOP
        SELECT
            c.data_type,
            c.numeric_precision::INTEGER AS numeric_precision,
            c.numeric_scale::INTEGER AS numeric_scale,
            c.is_nullable
        INTO actual_order_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
        AND c.table_name = 'orders'
        AND c.column_name = expected_order_column.column_name;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Required public.orders.% column is missing',
                expected_order_column.column_name;
        END IF;

        IF actual_order_column.data_type
            IS DISTINCT FROM expected_order_column.data_type
        OR actual_order_column.numeric_precision
            IS DISTINCT FROM expected_order_column.numeric_precision
        OR actual_order_column.numeric_scale
            IS DISTINCT FROM expected_order_column.numeric_scale
        OR actual_order_column.is_nullable IS DISTINCT FROM 'NO' THEN
            RAISE EXCEPTION
                'Existing public.orders.% has an incompatible type or nullability',
                expected_order_column.column_name;
        END IF;
    END LOOP;

    SELECT
        c.data_type,
        c.character_maximum_length::INTEGER AS character_maximum_length,
        c.is_nullable,
        c.column_default
    INTO status_column
    FROM information_schema.columns AS c
    WHERE c.table_schema = 'public'
    AND c.table_name = 'coupon_redemptions'
    AND c.column_name = 'status';

    IF NOT FOUND THEN
        SELECT COUNT(*)
        INTO redemption_count
        FROM public.coupon_redemptions;

        IF redemption_count > 0 THEN
            RAISE EXCEPTION
                'coupon_redemptions.status is absent but % rows exist; historical status cannot be inferred safely',
                redemption_count;
        END IF;

        ALTER TABLE public.coupon_redemptions
            ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'reserved';
    ELSE
        IF status_column.data_type IS DISTINCT FROM 'character varying'
        OR status_column.character_maximum_length IS DISTINCT FROM 16 THEN
            RAISE EXCEPTION
                'Existing public.coupon_redemptions.status has an incompatible type';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.coupon_redemptions
            WHERE status IS NULL
            OR status NOT IN ('reserved', 'redeemed')
        ) THEN
            RAISE EXCEPTION
                'Existing public.coupon_redemptions.status contains NULL or unsupported values';
        END IF;

        IF status_column.column_default IS NOT NULL THEN
            normalized_default := regexp_replace(
                lower(status_column.column_default),
                '::[a-z ]+',
                '',
                'g'
            );
            normalized_default := regexp_replace(
                normalized_default,
                '[[:space:]()]',
                '',
                'g'
            );

            IF normalized_default IS DISTINCT FROM '''reserved''' THEN
                RAISE EXCEPTION
                    'Existing public.coupon_redemptions.status has an unexpected default';
            END IF;
        ELSE
            ALTER TABLE public.coupon_redemptions
                ALTER COLUMN status SET DEFAULT 'reserved';
        END IF;

        IF status_column.is_nullable IS DISTINCT FROM 'NO' THEN
            ALTER TABLE public.coupon_redemptions
                ALTER COLUMN status SET NOT NULL;
        END IF;
    END IF;

    SELECT
        pg_get_constraintdef(c.oid),
        c.convalidated
    INTO
        status_constraint_definition,
        status_constraint_is_validated
    FROM pg_constraint AS c
    WHERE c.conrelid = 'public.coupon_redemptions'::regclass
    AND c.conname = 'ck_coupon_redemptions_status';

    IF NOT FOUND THEN
        ALTER TABLE public.coupon_redemptions
            ADD CONSTRAINT ck_coupon_redemptions_status
            CHECK (status IN ('reserved', 'redeemed'));
    ELSE
        IF position('status' IN lower(status_constraint_definition)) = 0
        OR position('reserved' IN lower(status_constraint_definition)) = 0
        OR position('redeemed' IN lower(status_constraint_definition)) = 0 THEN
            RAISE EXCEPTION
                'Existing ck_coupon_redemptions_status has an unexpected definition';
        END IF;

        IF NOT status_constraint_is_validated THEN
            ALTER TABLE public.coupon_redemptions
                VALIDATE CONSTRAINT ck_coupon_redemptions_status;
        END IF;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.orders
        WHERE subtotal_amount IS NULL
        OR discount_amount IS NULL
        OR subtotal_amount < 0
        OR discount_amount < 0
        OR discount_amount > subtotal_amount
    ) THEN
        RAISE EXCEPTION
            'Existing public.orders rows violate the subtotal/discount constraint; resolve the data before repair';
    END IF;

    SELECT
        c.oid,
        pg_get_constraintdef(c.oid),
        c.convalidated
    INTO
        constraint_oid,
        constraint_definition,
        constraint_is_validated
    FROM pg_constraint AS c
    WHERE c.conrelid = 'public.orders'::regclass
    AND c.conname = 'ck_orders_subtotal_discount_nonnegative';

    IF NOT FOUND THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT ck_orders_subtotal_discount_nonnegative
            CHECK (
                subtotal_amount >= 0
                AND discount_amount >= 0
                AND discount_amount <= subtotal_amount
            );
    ELSE
        normalized_constraint_definition := regexp_replace(
            lower(constraint_definition),
            '::[a-z ]+',
            '',
            'g'
        );
        normalized_constraint_definition := regexp_replace(
            normalized_constraint_definition,
            '[[:space:]()]',
            '',
            'g'
        );

        IF normalized_constraint_definition IS DISTINCT FROM
            'checksubtotal_amount>=0anddiscount_amount>=0anddiscount_amount<=subtotal_amount' THEN
            RAISE EXCEPTION
                'Existing ck_orders_subtotal_discount_nonnegative has an unexpected definition';
        END IF;

        IF NOT constraint_is_validated THEN
            ALTER TABLE public.orders
                VALIDATE CONSTRAINT ck_orders_subtotal_discount_nonnegative;
        END IF;
    END IF;
END;
$repair$;

DO $verify$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'coupon_redemptions'
        AND column_name = 'status'
        AND data_type = 'character varying'
        AND character_maximum_length = 16
        AND is_nullable = 'NO'
    ) THEN
        RAISE EXCEPTION
            'Post-repair contract failed for public.coupon_redemptions.status';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.coupon_redemptions'::regclass
        AND conname = 'ck_coupon_redemptions_status'
        AND convalidated
    ) THEN
        RAISE EXCEPTION
            'Post-repair contract failed for public.coupon_redemptions.ck_coupon_redemptions_status';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.orders'::regclass
        AND conname = 'ck_orders_subtotal_discount_nonnegative'
        AND convalidated
    ) THEN
        RAISE EXCEPTION
            'Post-repair contract failed for public.orders.ck_orders_subtotal_discount_nonnegative';
    END IF;
END;
$verify$;

COMMIT;
