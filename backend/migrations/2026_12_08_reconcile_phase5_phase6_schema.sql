-- DRAFT: additive Phase 5/6 reconciliation for the audited NexCart schema.
-- Do not run until the database identity and historical-order provenance have
-- been independently confirmed. This file is transactional and has not been run.
--
-- For an approved disposable test only, change the provenance value below to
-- 'YES' after confirming every existing order came from the pre-Phase-6 order
-- path and no external/manual order-total adjustments were applied. Do not
-- infer this from missing coupon_redemptions.
--
-- The database guard defaults to marketnest_reconciliation_test. A separate
-- review and explicit approval are required before targeting marketnest_db.

BEGIN;

SET LOCAL search_path = pg_catalog, public;
SET LOCAL nexcart.expected_database = 'marketnest_reconciliation_test';
SET LOCAL nexcart.confirm_legacy_order_source = 'NO';
SET LOCAL nexcart.approve_original_database = 'NO';

DO $$
BEGIN
    IF current_database() NOT IN (
        'marketnest_reconciliation_test',
        'marketnest_db'
    ) THEN
        RAISE EXCEPTION
            'Refusing reconciliation on unapproved database %',
            current_database();
    END IF;

    IF current_setting('nexcart.expected_database', true)
       IS DISTINCT FROM current_database() THEN
        RAISE EXCEPTION
            'Database identity mismatch: connected to %, expected %',
            current_database(),
            current_setting('nexcart.expected_database', true);
    END IF;

    IF current_database() = 'marketnest_db'
       AND current_setting('nexcart.approve_original_database', true)
           IS DISTINCT FROM 'YES' THEN
        RAISE EXCEPTION
            'Original database requires separate explicit operator approval';
    END IF;

    IF current_setting('nexcart.confirm_legacy_order_source', true)
       IS DISTINCT FROM 'YES' THEN
        RAISE EXCEPTION
            'Historical order source/pricing provenance is not confirmed';
    END IF;

    IF to_regclass('public.users') IS NULL
       OR to_regclass('public.products') IS NULL
       OR to_regclass('public.orders') IS NULL
       OR to_regclass('public.order_items') IS NULL
       OR to_regclass('public.coupons') IS NULL
       OR to_regclass('public.coupon_redemptions') IS NULL
       OR to_regclass('public.return_requests') IS NULL
       OR to_regclass('public.payment_refunds') IS NULL THEN
        RAISE EXCEPTION
            'A required public-schema base table is missing; inspect before repair';
    END IF;
END;
$$;

-- Serialize the data checks and DDL against application writes.
LOCK TABLE
    public.orders,
    public.order_items,
    public.coupons,
    public.coupon_redemptions,
    public.return_requests
IN ACCESS EXCLUSIVE MODE;

-- Existing wishlist tables may be complete, but an incomplete or differently
-- typed table is not guessed at or recreated. The transaction will fail closed.
DO $$
DECLARE
    expected_column RECORD;
    actual_column RECORD;
BEGIN
    FOR expected_column IN
        SELECT *
        FROM (VALUES
            ('wishlists', 'id', 'integer', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlists', 'user_id', 'integer', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlists', 'name', 'character varying', 80, NULL::integer, NULL::integer, 'NO'),
            ('wishlists', 'is_default', 'boolean', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlists', 'created_at', 'timestamp with time zone', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlists', 'updated_at', 'timestamp with time zone', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlist_items', 'id', 'integer', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlist_items', 'wishlist_id', 'integer', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlist_items', 'product_id', 'integer', NULL::integer, NULL::integer, NULL::integer, 'NO'),
            ('wishlist_items', 'created_at', 'timestamp with time zone', NULL::integer, NULL::integer, NULL::integer, 'NO')
        ) AS required(
            table_name,
            column_name,
            data_type,
            character_length,
            numeric_precision,
            numeric_scale,
            is_nullable
        )
    LOOP
        IF to_regclass(format('public.%I', expected_column.table_name))
           IS NOT NULL THEN
            SELECT
                c.data_type,
                c.character_maximum_length::integer AS character_length,
                c.numeric_precision::integer AS numeric_precision,
                c.numeric_scale::integer AS numeric_scale,
                c.is_nullable
            INTO actual_column
            FROM information_schema.columns AS c
            WHERE c.table_schema = 'public'
              AND c.table_name = expected_column.table_name
              AND c.column_name = expected_column.column_name;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'Existing %.% is incomplete; manual review required',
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
               OR actual_column.is_nullable
                    IS DISTINCT FROM expected_column.is_nullable THEN
                RAISE EXCEPTION
                    'Existing %.% has an unexpected definition',
                    expected_column.table_name,
                    expected_column.column_name;
            END IF;
        END IF;
    END LOOP;
END;
$$;

-- Snapshot and validate every existing order before any historical backfill.
-- Coupon-redemption rows are deliberately not used to infer historical discounts.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.orders AS o
        LEFT JOIN (
            SELECT
                oi.order_id,
                COUNT(*) AS item_count,
                SUM(oi.line_total) AS line_total_sum,
                SUM(oi.quantity::numeric * oi.unit_price) AS extended_total
            FROM public.order_items AS oi
            GROUP BY oi.order_id
        ) AS totals
          ON totals.order_id = o.id
        WHERE COALESCE(totals.item_count, 0) = 0
           OR o.total_amount IS DISTINCT FROM totals.line_total_sum
           OR o.total_amount IS DISTINCT FROM totals.extended_total
           OR EXISTS (
                SELECT 1
                FROM public.order_items AS oi
                WHERE oi.order_id = o.id
                  AND oi.line_total IS DISTINCT FROM
                      oi.quantity::numeric * oi.unit_price
           )
    ) THEN
        RAISE EXCEPTION
            'Order/item preflight failed: each order needs items and both item totals must equal orders.total_amount';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'coupon_redemptions'
          AND column_name = 'status'
    ) AND EXISTS (
        SELECT 1 FROM public.coupon_redemptions
    ) THEN
        RAISE EXCEPTION
            'coupon_redemptions.status is absent but rows exist; historical status cannot be fabricated';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.return_requests
        WHERE status <> 'rejected'
        GROUP BY order_id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION
            'Multiple active return requests for an order prevent the intended partial unique index';
    END IF;
END;
$$;

CREATE TEMP TABLE nexcart_reconcile_order_baseline
ON COMMIT DROP
AS
SELECT
    o.id AS order_id,
    o.total_amount,
    o.status,
    o.payment_status,
    COALESCE(totals.item_count, 0) AS item_count,
    totals.line_total_sum,
    totals.extended_total,
    COALESCE(totals.line_calculation_mismatch_count, 0)
        AS line_calculation_mismatch_count
FROM public.orders AS o
LEFT JOIN (
    SELECT
        oi.order_id,
        COUNT(*) AS item_count,
        SUM(oi.line_total) AS line_total_sum,
        SUM(oi.quantity::numeric * oi.unit_price) AS extended_total,
        COUNT(*) FILTER (
            WHERE oi.line_total IS DISTINCT FROM
                  oi.quantity::numeric * oi.unit_price
        ) AS line_calculation_mismatch_count
    FROM public.order_items AS oi
    GROUP BY oi.order_id
) AS totals
  ON totals.order_id = o.id;

CREATE TEMP TABLE nexcart_reconcile_counts_baseline
ON COMMIT DROP
AS
SELECT
    (SELECT COUNT(*) FROM public.coupons) AS coupon_count,
    (SELECT COUNT(*) FROM public.coupon_redemptions) AS redemption_count,
    (SELECT COUNT(*) FROM public.return_requests) AS return_request_count;

CREATE TABLE IF NOT EXISTS public.wishlists (
    id SERIAL CONSTRAINT wishlists_pkey PRIMARY KEY,
    user_id INTEGER NOT NULL
        CONSTRAINT wishlists_user_id_fkey
        REFERENCES public.users(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_wishlists_name_length
        CHECK (length(btrim(name)) BETWEEN 1 AND 80)
);

CREATE TABLE IF NOT EXISTS public.wishlist_items (
    id SERIAL CONSTRAINT wishlist_items_pkey PRIMARY KEY,
    wishlist_id INTEGER NOT NULL
        CONSTRAINT wishlist_items_wishlist_id_fkey
        REFERENCES public.wishlists(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL
        CONSTRAINT wishlist_items_product_id_fkey
        REFERENCES public.products(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_wishlist_items_wishlist_product
        UNIQUE (wishlist_id, product_id),
    CONSTRAINT ck_wishlist_items_product_id_positive
        CHECK (product_id > 0)
);

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32) NULL;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;

ALTER TABLE public.coupon_redemptions
    ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'reserved';

ALTER TABLE public.return_requests
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

-- Verify types, nullability and server defaults before writing accounting fields.
DO $$
DECLARE
    expected_column RECORD;
    actual_column RECORD;
    normalized_default TEXT;
BEGIN
    FOR expected_column IN
        SELECT *
        FROM (VALUES
            ('orders', 'subtotal_amount', 'numeric', NULL::integer, 10, 2, 'NO', '0'),
            ('orders', 'discount_amount', 'numeric', NULL::integer, 10, 2, 'NO', '0'),
            ('orders', 'coupon_code', 'character varying', 32, NULL::integer, NULL::integer, 'YES', NULL::text),
            ('orders', 'delivered_at', 'timestamp with time zone', NULL::integer, NULL::integer, NULL::integer, 'YES', NULL::text),
            ('coupon_redemptions', 'status', 'character varying', 16, NULL::integer, NULL::integer, 'NO', '''reserved'''),
            ('return_requests', 'rejection_reason', 'text', NULL::integer, NULL::integer, NULL::integer, 'YES', NULL::text)
        ) AS required(
            table_name,
            column_name,
            data_type,
            character_length,
            numeric_precision,
            numeric_scale,
            is_nullable,
            normalized_default
        )
    LOOP
        SELECT
            c.data_type,
            c.character_maximum_length::integer AS character_length,
            c.numeric_precision::integer AS numeric_precision,
            c.numeric_scale::integer AS numeric_scale,
            c.is_nullable,
            c.column_default
        INTO actual_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
          AND c.table_name = expected_column.table_name
          AND c.column_name = expected_column.column_name;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Required column %.% was not created',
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
           OR actual_column.is_nullable
                IS DISTINCT FROM expected_column.is_nullable THEN
            RAISE EXCEPTION
                'Column %.% does not match the ORM/migration type contract',
                expected_column.table_name,
                expected_column.column_name;
        END IF;

        normalized_default := actual_column.column_default;
        IF normalized_default IS NOT NULL THEN
            normalized_default := lower(normalized_default);
            normalized_default := regexp_replace(
                normalized_default,
                '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                '',
                'g'
            );
            normalized_default := regexp_replace(
                normalized_default,
                '[[:space:]()]',
                '',
                'g'
            );
        END IF;

        IF normalized_default IS DISTINCT FROM expected_column.normalized_default THEN
            RAISE EXCEPTION
                'Column %.% has an unexpected default',
                expected_column.table_name,
                expected_column.column_name;
        END IF;
    END LOOP;
END;
$$;

-- Accept only an untouched default or an already-correct legacy accounting
-- value. Never overwrite nonzero discounts or a recorded coupon code.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.orders AS o
        JOIN nexcart_reconcile_order_baseline AS b
          ON b.order_id = o.id
        WHERE (
            o.subtotal_amount IS DISTINCT FROM 0
            AND o.subtotal_amount IS DISTINCT FROM b.line_total_sum
        )
           OR o.discount_amount IS DISTINCT FROM 0
           OR o.coupon_code IS NOT NULL
    ) THEN
        RAISE EXCEPTION
            'Existing order accounting values conflict with the approved legacy no-adjustment backfill';
    END IF;
END;
$$;

-- Only the new accounting columns are written. Existing totals/statuses/items
-- are not changed; delivered_at is intentionally left untouched.
UPDATE public.orders AS o
SET
    subtotal_amount = b.line_total_sum,
    discount_amount = 0,
    coupon_code = NULL
FROM nexcart_reconcile_order_baseline AS b
WHERE b.order_id = o.id;

-- Add missing constraints; exact existing definitions are retained, while
-- same-name/different-definition objects abort the transaction.
DO $$
DECLARE
    expected_constraint RECORD;
    constraint_oid OID;
    actual_type "char";
    actual_definition TEXT;
    normalized_definition TEXT;
BEGIN
    FOR expected_constraint IN
        SELECT *
        FROM (VALUES
            ('wishlists', 'wishlists_pkey', 'p', 'primarykeyid', 'PRIMARY KEY (id)'),
            ('wishlists', 'wishlists_user_id_fkey', 'f', 'foreignkeyuser_idreferencesusersidondeletecascade', 'FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE'),
            ('wishlists', 'ck_wishlists_name_length', 'c', 'checklengthbtrimname>=1andlengthbtrimname<=80', 'CHECK (length(btrim(name)) BETWEEN 1 AND 80)'),
            ('wishlist_items', 'wishlist_items_pkey', 'p', 'primarykeyid', 'PRIMARY KEY (id)'),
            ('wishlist_items', 'wishlist_items_wishlist_id_fkey', 'f', 'foreignkeywishlist_idreferenceswishlistsidondeletecascade', 'FOREIGN KEY (wishlist_id) REFERENCES public.wishlists(id) ON DELETE CASCADE'),
            ('wishlist_items', 'wishlist_items_product_id_fkey', 'f', 'foreignkeyproduct_idreferencesproductsidondeletecascade', 'FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE'),
            ('wishlist_items', 'uq_wishlist_items_wishlist_product', 'u', 'uniquewishlist_id,product_id', 'UNIQUE (wishlist_id, product_id)'),
            ('wishlist_items', 'ck_wishlist_items_product_id_positive', 'c', 'checkproduct_id>0', 'CHECK (product_id > 0)'),
            ('orders', 'ck_orders_subtotal_discount_nonnegative', 'c', 'checksubtotal_amount>=0anddiscount_amount>=0anddiscount_amount<=subtotal_amount', 'CHECK (subtotal_amount >= 0 AND discount_amount >= 0 AND discount_amount <= subtotal_amount)'),
            ('coupons', 'ck_coupons_code_format', 'c', 'checkcode=uppercodeandlengthcode>=3andlengthcode<=32', 'CHECK (code = upper(code) AND length(code) BETWEEN 3 AND 32)'),
            ('coupons', 'ck_coupons_percentage_max', 'c', 'checkdiscount_type<>''percentage''ordiscount_value<=100', 'CHECK (discount_type <> ''percentage'' OR discount_value <= 100)'),
            ('coupon_redemptions', 'ck_coupon_redemptions_status', 'c', 'checkstatus=anyarray''reserved'',''redeemed''', 'CHECK (status IN (''reserved'', ''redeemed''))'),
            ('coupon_redemptions', 'ck_coupon_redemptions_discount_positive', 'c', 'checkdiscount_amount>0', 'CHECK (discount_amount > 0)'),
            ('return_requests', 'ck_return_requests_status', 'c', 'checkstatus=anyarray''pending'',''refund_pending'',''refunded'',''refund_failed'',''rejected''', 'CHECK (status IN (''pending'', ''refund_pending'', ''refunded'', ''refund_failed'', ''rejected''))'),
            ('return_requests', 'ck_return_requests_reason_length', 'c', 'checklengthtrimbothfromreason>=3andlengthtrimbothfromreason<=80', 'CHECK (length(trim(reason)) BETWEEN 3 AND 80)'),
            ('return_requests', 'ck_return_requests_details_length', 'c', 'checklengthtrimbothfromdetails>=10andlengthtrimbothfromdetails<=2000', 'CHECK (length(trim(details)) BETWEEN 10 AND 2000)')
        ) AS required(table_name, constraint_name, constraint_type, normalized_definition, clause)
    LOOP
        constraint_oid := NULL;
        SELECT c.oid, c.contype
        INTO constraint_oid, actual_type
        FROM pg_constraint AS c
        WHERE c.conrelid = to_regclass(format('public.%I', expected_constraint.table_name))
          AND c.conname = expected_constraint.constraint_name;

        IF constraint_oid IS NOT NULL THEN
            IF actual_type::text
               IS DISTINCT FROM expected_constraint.constraint_type THEN
                RAISE EXCEPTION
                    'Constraint name %.% is already used by a different constraint type',
                    expected_constraint.table_name,
                    expected_constraint.constraint_name;
            END IF;

            actual_definition := lower(
                pg_get_constraintdef(constraint_oid, true)
            );
            actual_definition := regexp_replace(
                actual_definition,
                '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                '',
                'g'
            );
            normalized_definition := regexp_replace(
                actual_definition,
                '[[:space:]()]',
                '',
                'g'
            );

            IF normalized_definition
               IS DISTINCT FROM expected_constraint.normalized_definition THEN
                RAISE EXCEPTION
                    'Constraint %.% has a conflicting definition: %',
                    expected_constraint.table_name,
                    expected_constraint.constraint_name,
                    pg_get_constraintdef(constraint_oid, true);
            END IF;
        ELSE
            IF expected_constraint.constraint_type IN ('c', 'f') THEN
                EXECUTE format(
                    'ALTER TABLE public.%I ADD CONSTRAINT %I %s NOT VALID',
                    expected_constraint.table_name,
                    expected_constraint.constraint_name,
                    expected_constraint.clause
                );
            ELSE
                EXECUTE format(
                    'ALTER TABLE public.%I ADD CONSTRAINT %I %s',
                    expected_constraint.table_name,
                    expected_constraint.constraint_name,
                    expected_constraint.clause
                );
            END IF;

            SELECT c.oid
            INTO constraint_oid
            FROM pg_constraint AS c
            WHERE c.conrelid = to_regclass(format('public.%I', expected_constraint.table_name))
              AND c.conname = expected_constraint.constraint_name;
        END IF;

        IF expected_constraint.constraint_type IN ('c', 'f') THEN
            IF EXISTS (
                SELECT 1
                FROM pg_constraint AS c
                WHERE c.oid = constraint_oid
                  AND NOT c.convalidated
            ) THEN
                EXECUTE format(
                    'ALTER TABLE public.%I VALIDATE CONSTRAINT %I',
                    expected_constraint.table_name,
                    expected_constraint.constraint_name
                );
            END IF;
        END IF;
    END LOOP;
END;
$$;

-- Verify index names, ownership, keys, predicates, access method and validity.
-- Exact existing indexes are retained; a name collision with a different
-- definition aborts instead of being silently accepted by IF NOT EXISTS.
DO $$
DECLARE
    expected_index RECORD;
    index_oid OID;
    index_table_oid OID;
    is_unique BOOLEAN;
    is_primary BOOLEAN;
    is_valid BOOLEAN;
    is_ready BOOLEAN;
    is_live BOOLEAN;
    key_count INTEGER;
    access_method TEXT;
    actual_key TEXT;
    actual_predicate TEXT;
    index_relation_kind "char";
    stored_column_count INTEGER;
BEGIN
    FOR expected_index IN
        SELECT *
        FROM (VALUES
            ('coupons', 'uq_coupons_code_ci', TRUE, 1, 'lower((code))', NULL::text, NULL::text, 'CREATE UNIQUE INDEX uq_coupons_code_ci ON public.coupons USING btree (lower(code))'),
            ('wishlists', 'uq_wishlists_user_name_ci', TRUE, 2, 'user_id', 'lower((name))', NULL::text, 'CREATE UNIQUE INDEX uq_wishlists_user_name_ci ON public.wishlists USING btree (user_id, lower(name))'),
            ('wishlists', 'uq_wishlists_default_per_user', TRUE, 1, 'user_id', NULL::text, 'is_default', 'CREATE UNIQUE INDEX uq_wishlists_default_per_user ON public.wishlists USING btree (user_id) WHERE is_default = TRUE'),
            ('wishlists', 'ix_wishlists_user_updated_at', FALSE, 2, 'user_id', 'updated_at', NULL::text, 'CREATE INDEX ix_wishlists_user_updated_at ON public.wishlists USING btree (user_id, updated_at)'),
            ('wishlist_items', 'ix_wishlist_items_wishlist_created_at', FALSE, 2, 'wishlist_id', 'created_at', NULL::text, 'CREATE INDEX ix_wishlist_items_wishlist_created_at ON public.wishlist_items USING btree (wishlist_id, created_at)'),
            ('wishlist_items', 'ix_wishlist_items_product_id', FALSE, 1, 'product_id', NULL::text, NULL::text, 'CREATE INDEX ix_wishlist_items_product_id ON public.wishlist_items USING btree (product_id)'),
            ('return_requests', 'uq_return_requests_active_order', TRUE, 1, 'order_id', NULL::text, 'status<>''rejected''', 'CREATE UNIQUE INDEX uq_return_requests_active_order ON public.return_requests USING btree (order_id) WHERE status <> ''rejected''')
        ) AS required(
            table_name,
            index_name,
            is_unique,
            key_count,
            key_1,
            key_2,
            predicate,
            create_statement
        )
    LOOP
        index_oid := to_regclass(format('public.%I', expected_index.index_name));

        IF index_oid IS NULL THEN
            EXECUTE expected_index.create_statement;
            index_oid := to_regclass(format('public.%I', expected_index.index_name));
        END IF;

        SELECT
            idx.relkind,
            i.indrelid,
            i.indisunique,
            i.indisprimary,
            i.indisvalid,
            i.indisready,
            i.indislive,
            i.indnkeyatts,
            i.indnatts,
            am.amname
        INTO
            index_relation_kind,
            index_table_oid,
            is_unique,
            is_primary,
            is_valid,
            is_ready,
            is_live,
            key_count,
            stored_column_count,
            access_method
        FROM pg_class AS idx
        JOIN pg_namespace AS idx_ns
          ON idx_ns.oid = idx.relnamespace
        LEFT JOIN pg_index AS i
          ON i.indexrelid = idx.oid
        LEFT JOIN pg_class AS table_rel
          ON table_rel.oid = i.indrelid
        LEFT JOIN pg_am AS am
          ON am.oid = idx.relam
        WHERE idx.oid = index_oid
          AND idx_ns.nspname = 'public';

        IF NOT FOUND
           OR index_relation_kind <> 'i'
           OR index_table_oid <> to_regclass(format('public.%I', expected_index.table_name))
           OR is_unique IS DISTINCT FROM expected_index.is_unique
           OR is_primary IS DISTINCT FROM FALSE
           OR is_valid IS DISTINCT FROM TRUE
           OR is_ready IS DISTINCT FROM TRUE
           OR is_live IS DISTINCT FROM TRUE
           OR key_count IS DISTINCT FROM expected_index.key_count
           OR stored_column_count IS DISTINCT FROM expected_index.key_count
           OR access_method IS DISTINCT FROM 'btree' THEN
            RAISE EXCEPTION
                'Index public.% does not match the expected table/validity/key contract',
                expected_index.index_name;
        END IF;

        actual_key := lower(pg_get_indexdef(index_oid, 1, true));
        actual_key := regexp_replace(
            actual_key,
            '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
            '',
            'g'
        );
        actual_key := regexp_replace(
            actual_key,
            '[[:space:]()]',
            '',
            'g'
        );
        IF actual_key IS DISTINCT FROM regexp_replace(
            lower(expected_index.key_1),
            '[[:space:]()]',
            '',
            'g'
        ) THEN
            RAISE EXCEPTION
                'Index public.% has an unexpected first key: %',
                expected_index.index_name,
                actual_key;
        END IF;

        IF expected_index.key_2 IS NOT NULL THEN
            actual_key := lower(pg_get_indexdef(index_oid, 2, true));
            actual_key := regexp_replace(
                actual_key,
                '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                '',
                'g'
            );
            actual_key := regexp_replace(
                actual_key,
                '[[:space:]()]',
                '',
                'g'
            );
            IF actual_key IS DISTINCT FROM regexp_replace(
                lower(expected_index.key_2),
                '[[:space:]()]',
                '',
                'g'
            ) THEN
                RAISE EXCEPTION
                    'Index public.% has an unexpected second key: %',
                    expected_index.index_name,
                    actual_key;
            END IF;
        END IF;

        IF expected_index.predicate IS NULL THEN
            IF EXISTS (
                SELECT 1
                FROM pg_index AS i
                WHERE i.indexrelid = index_oid
                  AND i.indpred IS NOT NULL
            ) THEN
                RAISE EXCEPTION
                    'Index public.% unexpectedly has a predicate',
                    expected_index.index_name;
            END IF;
        ELSE
            SELECT pg_get_expr(i.indpred, i.indrelid)
            INTO actual_predicate
            FROM pg_index AS i
            WHERE i.indexrelid = index_oid;

            actual_predicate := lower(actual_predicate);
            actual_predicate := regexp_replace(
                actual_predicate,
                '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                '',
                'g'
            );
            actual_predicate := regexp_replace(
                actual_predicate,
                '[[:space:]()]',
                '',
                'g'
            );

            IF expected_index.predicate = 'is_default' THEN
                IF actual_predicate NOT IN ('is_default', 'is_default=true') THEN
                    RAISE EXCEPTION
                        'Index public.% has an unexpected predicate: %',
                        expected_index.index_name,
                        actual_predicate;
                END IF;
            ELSIF actual_predicate IS DISTINCT FROM expected_index.predicate THEN
                RAISE EXCEPTION
                    'Index public.% has an unexpected predicate: %',
                    expected_index.index_name,
                    actual_predicate;
            END IF;
        END IF;
    END LOOP;
END;
$$;

-- The replacement partial index now exists. Remove only the confirmed
-- unconditional single-column order_id uniqueness; retain all other indexes.
DO $$
DECLARE
    unconditional_count INTEGER;
    unconditional_name TEXT;
    unconditional_oid OID;
    constraint_oid OID;
    constraint_name TEXT;
    constraint_type "char";
    is_deferrable BOOLEAN;
    normalized_definition TEXT;
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint AS c
        WHERE c.conrelid = 'public.return_requests'::regclass
          AND c.conname = 'uq_return_requests_order'
          AND (
              c.contype <> 'u'
              OR c.condeferrable
              OR regexp_replace(
                    lower(pg_get_constraintdef(c.oid, true)),
                    '[[:space:]()]',
                    '',
                    'g'
                 ) <> 'uniqueorder_id'
          )
    ) THEN
        RAISE EXCEPTION
            'uq_return_requests_order exists with an unexpected constraint definition';
    END IF;

    SELECT COUNT(*), MIN(idx.relname)
    INTO unconditional_count, unconditional_name
    FROM pg_index AS i
    JOIN pg_class AS idx
      ON idx.oid = i.indexrelid
    WHERE i.indrelid = 'public.return_requests'::regclass
      AND i.indisunique
      AND NOT i.indisprimary
      AND i.indpred IS NULL
      AND i.indnkeyatts = 1
      AND i.indnatts = 1
      AND pg_get_indexdef(i.indexrelid, 1, true) = 'order_id';

    IF unconditional_count > 1 THEN
        RAISE EXCEPTION
            'Multiple unconditional unique indexes on return_requests.order_id require manual review';
    END IF;

    IF unconditional_count = 1 THEN
        IF unconditional_name <> 'uq_return_requests_order' THEN
            RAISE EXCEPTION
                'Unexpected unconditional unique index % on return_requests.order_id',
                unconditional_name;
        END IF;

        SELECT i.indexrelid
        INTO unconditional_oid
        FROM pg_index AS i
        JOIN pg_class AS idx
          ON idx.oid = i.indexrelid
        WHERE i.indrelid = 'public.return_requests'::regclass
          AND idx.relname = unconditional_name;

        IF regexp_replace(
               lower(pg_get_indexdef(unconditional_oid)),
               '[[:space:]]+',
               '',
               'g'
           ) <> 'createuniqueindexuq_return_requests_orderonpublic.return_requestsusingbtree(order_id)' THEN
            RAISE EXCEPTION
                'uq_return_requests_order index definition is not the audited unconditional index';
        END IF;

        SELECT c.oid, c.conname, c.contype, c.condeferrable
        INTO constraint_oid, constraint_name, constraint_type, is_deferrable
        FROM pg_constraint AS c
        WHERE c.conindid = unconditional_oid;

        IF constraint_oid IS NOT NULL THEN
            normalized_definition := regexp_replace(
                lower(pg_get_constraintdef(constraint_oid, true)),
                '[[:space:]()]',
                '',
                'g'
            );
            IF constraint_name <> 'uq_return_requests_order'
               OR constraint_type <> 'u'
               OR is_deferrable
               OR normalized_definition <> 'uniqueorder_id' THEN
                RAISE EXCEPTION
                    'Unconditional return-request uniqueness is not the expected constraint';
            END IF;

            ALTER TABLE public.return_requests
                DROP CONSTRAINT uq_return_requests_order;
        ELSE
            DROP INDEX public.uq_return_requests_order;
        END IF;
    ELSIF to_regclass('public.uq_return_requests_order') IS NOT NULL THEN
        RAISE EXCEPTION
            'Object uq_return_requests_order exists but is not the expected unconditional unique index';
    END IF;
END;
$$;

-- Fail if the migration changed any historical total, order/payment status,
-- item aggregate, or commerce-row count.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM nexcart_reconcile_order_baseline AS before_state
        FULL JOIN (
            SELECT
                o.id AS order_id,
                o.total_amount,
                o.status,
                o.payment_status,
                COALESCE(totals.item_count, 0) AS item_count,
                totals.line_total_sum,
                totals.extended_total,
                COALESCE(totals.line_calculation_mismatch_count, 0)
                    AS line_calculation_mismatch_count
            FROM public.orders AS o
            LEFT JOIN (
                SELECT
                    oi.order_id,
                    COUNT(*) AS item_count,
                    SUM(oi.line_total) AS line_total_sum,
                    SUM(oi.quantity::numeric * oi.unit_price) AS extended_total,
                    COUNT(*) FILTER (
                        WHERE oi.line_total IS DISTINCT FROM
                              oi.quantity::numeric * oi.unit_price
                    ) AS line_calculation_mismatch_count
                FROM public.order_items AS oi
                GROUP BY oi.order_id
            ) AS totals
              ON totals.order_id = o.id
        ) AS after_state
          ON after_state.order_id = before_state.order_id
        WHERE before_state.order_id IS NULL
           OR after_state.order_id IS NULL
           OR before_state.total_amount IS DISTINCT FROM after_state.total_amount
           OR before_state.status IS DISTINCT FROM after_state.status
           OR before_state.payment_status IS DISTINCT FROM after_state.payment_status
           OR before_state.item_count IS DISTINCT FROM after_state.item_count
           OR before_state.line_total_sum IS DISTINCT FROM after_state.line_total_sum
           OR before_state.extended_total IS DISTINCT FROM after_state.extended_total
           OR before_state.line_calculation_mismatch_count
                IS DISTINCT FROM after_state.line_calculation_mismatch_count
    ) THEN
        RAISE EXCEPTION
            'Historical order/item integrity changed during reconciliation';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM nexcart_reconcile_counts_baseline AS before_state
        WHERE before_state.coupon_count
                <> (SELECT COUNT(*) FROM public.coupons)
           OR before_state.redemption_count
                <> (SELECT COUNT(*) FROM public.coupon_redemptions)
           OR before_state.return_request_count
                <> (SELECT COUNT(*) FROM public.return_requests)
    ) THEN
        RAISE EXCEPTION
            'Coupon, redemption, or return-request rows changed during reconciliation';
    END IF;

    IF pg_get_serial_sequence('public.wishlists', 'id') IS NULL
       OR pg_get_serial_sequence('public.wishlist_items', 'id') IS NULL THEN
        RAISE EXCEPTION
            'Wishlist primary-key columns are missing their owned serial/identity sequence';
    END IF;

    IF (
        SELECT lower(column_default)
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'wishlists'
          AND column_name = 'is_default'
    ) IS DISTINCT FROM 'false'
       OR (
        SELECT lower(column_default)
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'wishlists'
          AND column_name = 'created_at'
    ) IS DISTINCT FROM 'current_timestamp'
       OR (
        SELECT lower(column_default)
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'wishlists'
          AND column_name = 'updated_at'
    ) IS DISTINCT FROM 'current_timestamp'
       OR (
        SELECT lower(column_default)
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'wishlist_items'
          AND column_name = 'created_at'
    ) IS DISTINCT FROM 'current_timestamp' THEN
        RAISE EXCEPTION
            'Wishlist default values do not match the migration/ORM contract';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.orders AS o
        JOIN nexcart_reconcile_order_baseline AS b
          ON b.order_id = o.id
        WHERE o.subtotal_amount IS DISTINCT FROM b.line_total_sum
           OR o.discount_amount IS DISTINCT FROM 0
           OR o.coupon_code IS NOT NULL
    ) THEN
        RAISE EXCEPTION
            'Post-backfill order accounting values failed validation';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_index AS i
        WHERE i.indrelid = 'public.return_requests'::regclass
          AND i.indisunique
          AND NOT i.indisprimary
          AND i.indpred IS NULL
          AND i.indnkeyatts = 1
          AND i.indnatts = 1
          AND pg_get_indexdef(i.indexrelid, 1, true) = 'order_id'
    ) THEN
        RAISE EXCEPTION
            'Unconditional unique order_id index remains on return_requests';
    END IF;
END;
$$;

COMMIT;
