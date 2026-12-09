    -- Additive Phase 5/6 reconciliation for the audited NexCart schema.
    -- Run each invocation as one standalone transaction batch. Do not run
    -- statement-by-statement with implicit commits. A schema-only NO invocation
    -- may be followed by a separate YES invocation only after provenance approval.
    -- Before schema-only execution, confirm database identity, fresh backup, and
    -- read-only structural/data preflights. Provenance approval is not needed for
    -- schema-only work and must remain NO unless backfill is separately approved.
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
        NOT IN ('NO', 'YES') THEN
            RAISE EXCEPTION
                'Invalid historical provenance approval value; use NO for schema-only reconciliation or YES only after independent approval';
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

    -- Verify base objects and key contracts before any wishlist DDL.
    DO $$
    BEGIN
        IF EXISTS (
            SELECT 1
            FROM (VALUES ('users'), ('products'), ('orders'), ('order_items'),
                        ('coupons'), ('coupon_redemptions'), ('return_requests'),
                        ('payment_refunds')) AS required(name)
            WHERE NOT EXISTS (
                SELECT 1
                FROM pg_class AS c
                JOIN pg_namespace AS n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public'
                AND c.relname = required.name
                AND c.relkind IN ('r', 'p')
            )
        ) THEN
            RAISE EXCEPTION
                'A required public base object is missing or is not an actual table';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM (VALUES
                ('users', 'id'),
                ('products', 'id')
            ) AS required(table_name, column_name)
            JOIN pg_attribute AS a
            ON a.attrelid = format('public.%I', required.table_name)::regclass
            AND a.attname = required.column_name
            AND NOT a.attisdropped
            WHERE a.atttypid <> 'integer'::regtype
            OR a.attnotnull IS DISTINCT FROM TRUE
        ) THEN
            RAISE EXCEPTION
                'users.id or products.id is not a NOT NULL integer primary key';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint AS c
            JOIN pg_attribute AS a
            ON a.attrelid = c.conrelid
            AND a.attnum = ANY(c.conkey)
            WHERE c.conrelid = 'public.users'::regclass
            AND c.contype = 'p'
            AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                    WHERE attrelid = 'public.users'::regclass
                                    AND attname = 'id')]::smallint[]
        ) OR NOT EXISTS (
            SELECT 1
            FROM pg_constraint AS c
            WHERE c.conrelid = 'public.products'::regclass
            AND c.contype = 'p'
            AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                    WHERE attrelid = 'public.products'::regclass
                                    AND attname = 'id')]::smallint[]
        ) THEN
            RAISE EXCEPTION
                'users.id or products.id is missing a valid single-column primary key';
        END IF;
    END;
    $$;

    -- STAGE A: complete fail-closed preflight.  No base-table DDL or data mutation
    -- is permitted before this block completes successfully.
    -- Verify wishlist object compatibility if either existing wishlist table exists.
    DO $$
    DECLARE
        wishlists_oid OID;
        wishlist_items_oid OID;
        sequence_oid OID;
        sequence_name TEXT;
        sequence_settings RECORD;
        index_oid OID;
    BEGIN
        wishlists_oid := to_regclass('public.wishlists');
        wishlist_items_oid := to_regclass('public.wishlist_items');

        IF (wishlists_oid IS NULL) <> (wishlist_items_oid IS NULL) THEN
            RAISE EXCEPTION
                'Incompatible partial wishlist installation: wishlists and wishlist_items must both exist or both be absent';
        END IF;

        IF wishlists_oid IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM pg_class
                WHERE oid = wishlists_oid AND relkind IN ('r','p')
            ) OR NOT EXISTS (
                SELECT 1 FROM pg_class
                WHERE oid = wishlist_items_oid AND relkind IN ('r','p')
            ) THEN
                RAISE EXCEPTION 'Existing wishlist objects must be base tables';
            END IF;

            IF EXISTS (
                SELECT 1
                FROM (VALUES
                    ('wishlists','id','integer',NULL::integer,NULL::integer,NULL::integer,'NO','nextval'),
                    ('wishlists','user_id','integer',NULL::integer,NULL::integer,NULL::integer,'NO',NULL::text),
                    ('wishlists','name','character varying',80,NULL::integer,NULL::integer,'NO',NULL::text),
                    ('wishlists','is_default','boolean',NULL::integer,NULL::integer,NULL::integer,'NO','false'),
                    ('wishlists','created_at','timestamp with time zone',NULL::integer,NULL::integer,NULL::integer,'NO','current_timestamp'),
                    ('wishlists','updated_at','timestamp with time zone',NULL::integer,NULL::integer,NULL::integer,'NO','current_timestamp'),
                    ('wishlist_items','id','integer',NULL::integer,NULL::integer,NULL::integer,'NO','nextval'),
                    ('wishlist_items','wishlist_id','integer',NULL::integer,NULL::integer,NULL::integer,'NO',NULL::text),
                    ('wishlist_items','product_id','integer',NULL::integer,NULL::integer,NULL::integer,'NO',NULL::text),
                    ('wishlist_items','created_at','timestamp with time zone',NULL::integer,NULL::integer,NULL::integer,'NO','current_timestamp')
                ) AS required(table_name,column_name,data_type,char_len,num_precision,num_scale,is_nullable,default_kind)
                LEFT JOIN information_schema.columns AS c
                ON c.table_schema = 'public'
                AND c.table_name = required.table_name
                AND c.column_name = required.column_name
                WHERE c.column_name IS NULL
                OR c.data_type IS DISTINCT FROM required.data_type
                OR c.character_maximum_length::integer IS DISTINCT FROM required.char_len
                OR c.numeric_precision::integer IS DISTINCT FROM required.num_precision
                OR c.numeric_scale::integer IS DISTINCT FROM required.num_scale
                OR c.is_nullable IS DISTINCT FROM required.is_nullable
            ) THEN
                RAISE EXCEPTION 'Existing wishlist table column contract is incomplete or incompatible';
            END IF;

            -- Required primary keys and exact foreign-key actions/columns.
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = wishlists_oid AND contype='p'
                AND convalidated
                AND conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlists_oid AND attname='id')
                ]::smallint[]
            ) OR NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = wishlist_items_oid AND contype='p'
                AND convalidated
                AND conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlist_items_oid AND attname='id')
                ]::smallint[]
            ) THEN
                RAISE EXCEPTION 'Wishlist primary key contract is missing or incompatible';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint AS c
                WHERE c.conrelid = wishlists_oid
                AND c.contype='f'
                AND c.convalidated
                AND NOT c.condeferrable
                AND NOT c.condeferred
                AND c.conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlists_oid AND attname='user_id')
                ]::smallint[]
                AND c.confkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid='public.users'::regclass AND attname='id')
                ]::smallint[]
                AND c.confrelid='public.users'::regclass
                AND c.confdeltype='c'
            ) OR NOT EXISTS (
                SELECT 1 FROM pg_constraint AS c
                WHERE c.conrelid = wishlist_items_oid
                AND c.contype='f'
                AND c.convalidated
                AND NOT c.condeferrable
                AND NOT c.condeferred
                AND c.conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlist_items_oid AND attname='wishlist_id')
                ]::smallint[]
                AND c.confkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlists_oid AND attname='id')
                ]::smallint[]
                AND c.confrelid=wishlists_oid
                AND c.confdeltype='c'
            ) OR NOT EXISTS (
                SELECT 1 FROM pg_constraint AS c
                WHERE c.conrelid = wishlist_items_oid
                AND c.contype='f'
                AND c.convalidated
                AND NOT c.condeferrable
                AND NOT c.condeferred
                AND c.conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlist_items_oid AND attname='product_id')
                ]::smallint[]
                AND c.confkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid='public.products'::regclass AND attname='id')
                ]::smallint[]
                AND c.confrelid='public.products'::regclass
                AND c.confdeltype='c'
            ) THEN
                RAISE EXCEPTION 'Wishlist foreign-key columns, targets, or cascade actions are incompatible';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid=wishlist_items_oid
                AND contype='u'
                AND convalidated
                AND NOT condeferrable
                AND NOT condeferred
                AND conkey=ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlist_items_oid AND attname='wishlist_id'),
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid=wishlist_items_oid AND attname='product_id')
                ]::smallint[]
            ) THEN
                RAISE EXCEPTION 'Existing wishlist_items unique (wishlist_id, product_id) rule is missing';
            END IF;

            -- Serial/identity sequence existence, type, ownership and defaults.
            FOR sequence_name IN
                SELECT pg_get_serial_sequence(table_name, 'id')
                FROM (VALUES ('public.wishlists'), ('public.wishlist_items')) AS t(table_name)
            LOOP
                IF sequence_name IS NULL THEN
                    RAISE EXCEPTION 'Wishlist id column has no owned sequence';
                END IF;
                sequence_oid := sequence_name::regclass;
                IF NOT EXISTS (
                    SELECT 1 FROM pg_class
                    WHERE oid=sequence_oid AND relkind='S'
                ) THEN
                    RAISE EXCEPTION 'Wishlist id sequence is not a sequence';
                END IF;
                IF NOT EXISTS (
                    SELECT 1 FROM pg_sequence
                    WHERE seqrelid=sequence_oid
                    AND seqtypid IN ('integer'::regtype,'bigint'::regtype)
                ) THEN
                    RAISE EXCEPTION 'Wishlist sequence data type is incompatible with INTEGER ids';
                END IF;
                IF NOT EXISTS (
                    SELECT 1
                    FROM pg_depend AS d
                    JOIN pg_class AS s ON s.oid=d.objid
                    WHERE d.classid='pg_class'::regclass
                    AND d.refclassid='pg_class'::regclass
                    AND d.deptype='a'
                    AND d.objid=sequence_oid
                ) THEN
                    RAISE EXCEPTION 'Wishlist sequence is not owned by its id column';
                END IF;
                SELECT * INTO sequence_settings
                FROM pg_sequences
                WHERE schemaname='public'
                AND sequencename=regexp_replace(sequence_name, '^public\.', '');
                IF NOT FOUND
                OR sequence_settings.increment_by IS DISTINCT FROM 1
                OR sequence_settings.min_value IS DISTINCT FROM 1
                OR sequence_settings.cycle IS DISTINCT FROM FALSE THEN
                    RAISE EXCEPTION 'Wishlist sequence settings are incompatible';
                END IF;
            END LOOP;

            IF EXISTS (
                SELECT 1
                FROM (VALUES
                    ('wishlists','is_default','false'),
                    ('wishlists','created_at','current_timestamp'),
                    ('wishlists','updated_at','current_timestamp'),
                    ('wishlist_items','created_at','current_timestamp')
                ) AS required(table_name,column_name,required_default)
                JOIN information_schema.columns AS c
                ON c.table_schema='public'
                AND c.table_name=required.table_name
                AND c.column_name=required.column_name
                WHERE lower(c.column_default) IS DISTINCT FROM required_default
            ) THEN
                RAISE EXCEPTION 'Wishlist column default is missing or incompatible';
            END IF;

            IF EXISTS (
                SELECT 1
                FROM (VALUES ('wishlists'),('wishlist_items')) AS t(table_name)
                JOIN pg_attribute AS a
                ON a.attrelid=to_regclass(format('public.%I',t.table_name))
                AND a.attname='id'
                WHERE pg_get_serial_sequence(format('public.%I',t.table_name),'id') IS NULL
                OR a.attidentity = '' AND
                    NOT EXISTS (
                        SELECT 1 FROM pg_attrdef AS ad
                        WHERE ad.adrelid=a.attrelid
                        AND ad.adnum=a.attnum
                        AND pg_get_expr(ad.adbin,ad.adrelid)
                            LIKE 'nextval(%'
                    )
            ) THEN
                RAISE EXCEPTION 'Wishlist id column default does not reference its owned sequence';
            END IF;

            FOREACH index_oid IN ARRAY ARRAY[
                to_regclass('public.uq_wishlists_user_name_ci'),
                to_regclass('public.uq_wishlists_default_per_user'),
                to_regclass('public.ix_wishlists_user_updated_at'),
                to_regclass('public.ix_wishlist_items_wishlist_created_at'),
                to_regclass('public.ix_wishlist_items_product_id')
            ] LOOP
                IF index_oid IS NULL THEN
                    RAISE EXCEPTION 'Existing wishlist installation is missing a required index';
                END IF;
            END LOOP;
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
                OR (
                        actual_column.is_nullable
                            IS DISTINCT FROM expected_column.is_nullable
                        AND NOT (
                            expected_column.table_name = 'orders'
                            AND expected_column.column_name IN (
                                'subtotal_amount', 'discount_amount'
                            )
                        )
                ) THEN
                    RAISE EXCEPTION
                        'Existing %.% has an unexpected definition',
                        expected_column.table_name,
                        expected_column.column_name;
                END IF;
            END IF;
        END LOOP;

        IF to_regclass('public.wishlists') IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM pg_class
                WHERE oid = 'public.wishlists'::regclass
                AND relkind IN ('r','p')
            ) THEN
                RAISE EXCEPTION 'Existing public.wishlists is not a base table';
            END IF;
            IF pg_get_serial_sequence('public.wishlists', 'id') IS NULL THEN
                RAISE EXCEPTION 'Existing wishlists.id has no usable owned sequence';
            END IF;
            IF NOT EXISTS (
                SELECT 1
                FROM pg_depend AS d
                JOIN pg_class AS s ON s.oid = d.objid
                JOIN pg_attribute AS a
                ON a.attrelid = d.refobjid
                AND a.attnum = d.refobjsubid
                WHERE d.classid = 'pg_class'::regclass
                AND d.refclassid = 'pg_class'::regclass
                AND d.refobjid = 'public.wishlists'::regclass
                AND d.refobjsubid =
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid = 'public.wishlists'::regclass
                        AND attname = 'id')
                AND d.deptype = 'a'
                AND s.oid::regclass::text =
                    pg_get_serial_sequence('public.wishlists','id')
            ) THEN
                RAISE EXCEPTION 'Wishlists id sequence is not owned by wishlists.id';
            END IF;
        END IF;

        IF to_regclass('public.wishlist_items') IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM pg_class
                WHERE oid = 'public.wishlist_items'::regclass
                AND relkind IN ('r','p')
            ) THEN
                RAISE EXCEPTION 'Existing public.wishlist_items is not a base table';
            END IF;
            IF pg_get_serial_sequence('public.wishlist_items', 'id') IS NULL THEN
                RAISE EXCEPTION 'Existing wishlist_items.id has no usable owned sequence';
            END IF;
            IF NOT EXISTS (
                SELECT 1
                FROM pg_depend AS d
                JOIN pg_class AS s ON s.oid = d.objid
                JOIN pg_attribute AS a
                ON a.attrelid = d.refobjid
                AND a.attnum = d.refobjsubid
                WHERE d.classid = 'pg_class'::regclass
                AND d.refclassid = 'pg_class'::regclass
                AND d.refobjid = 'public.wishlist_items'::regclass
                AND d.refobjsubid =
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid = 'public.wishlist_items'::regclass
                        AND attname = 'id')
                AND d.deptype = 'a'
                AND s.oid::regclass::text =
                    pg_get_serial_sequence('public.wishlist_items','id')
            ) THEN
                RAISE EXCEPTION 'Wishlist-items id sequence is not owned by wishlist_items.id';
            END IF;
        END IF;
    END;
    $$;

    -- If wishlist tables already exist, fail closed before any DDL or data write.
    DO $$
    BEGIN
        IF to_regclass('public.wishlists') IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM pg_class
                WHERE oid = 'public.wishlists'::regclass
                AND relkind IN ('r','p')
            ) THEN
                RAISE EXCEPTION 'Existing public.wishlists is not an actual table';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.wishlists'::regclass
                AND contype = 'p'
                AND conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid = 'public.wishlists'::regclass
                        AND attname = 'id')
                ]::smallint[]
            ) THEN
                RAISE EXCEPTION 'Existing wishlists.id has no valid primary key';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.wishlists'::regclass
                AND contype = 'f'
                AND confrelid = 'public.users'::regclass
                AND confdeltype = 'c'
            ) THEN
                RAISE EXCEPTION 'Existing wishlists.user_id foreign key is incompatible';
            END IF;
        END IF;

        IF to_regclass('public.wishlist_items') IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM pg_class
                WHERE oid = 'public.wishlist_items'::regclass
                AND relkind IN ('r','p')
            ) THEN
                RAISE EXCEPTION 'Existing public.wishlist_items is not an actual table';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.wishlist_items'::regclass
                AND contype = 'p'
                AND conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid = 'public.wishlist_items'::regclass
                        AND attname = 'id')
                ]::smallint[]
            ) THEN
                RAISE EXCEPTION 'Existing wishlist_items.id has no valid primary key';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint AS c
                WHERE c.conrelid = 'public.wishlist_items'::regclass
                AND c.contype = 'f'
                AND c.confrelid = 'public.wishlists'::regclass
                AND c.confdeltype = 'c'
                AND c.conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid = 'public.wishlist_items'::regclass
                        AND attname = 'wishlist_id')
                ]::smallint[]
            ) OR NOT EXISTS (
                SELECT 1 FROM pg_constraint AS c
                WHERE c.conrelid = 'public.wishlist_items'::regclass
                AND c.contype = 'f'
                AND c.confrelid = 'public.products'::regclass
                AND c.confdeltype = 'c'
                AND c.conkey = ARRAY[
                    (SELECT attnum FROM pg_attribute
                    WHERE attrelid = 'public.wishlist_items'::regclass
                        AND attname = 'product_id')
                ]::smallint[]
            ) THEN
                RAISE EXCEPTION 'Existing wishlist-item foreign keys are incompatible';
            END IF;
        END IF;
    END;
    $$;

    -- Snapshot and validate every existing order before any historical backfill.
    -- Coupon-redemption rows are deliberately not used to infer historical discounts.
    DO $$
    BEGIN
        IF (SELECT COUNT(*) FROM public.orders) IS DISTINCT FROM 19
        OR EXISTS (
                SELECT 1
                FROM public.orders
                WHERE id NOT BETWEEN 1 AND 19
        )
        OR (SELECT COUNT(DISTINCT id) FROM public.orders) IS DISTINCT FROM 19
        OR EXISTS (
                SELECT 1
                FROM generate_series(1, 19) AS expected(id)
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.orders AS o WHERE o.id = expected.id
                )
        ) THEN
            RAISE EXCEPTION
                'Historical order baseline mismatch: exactly orders 1 through 19 are required';
        END IF;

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
        ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL;
    ALTER TABLE public.orders
        ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL;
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
                ('orders', 'subtotal_amount', 'numeric', NULL::integer, 10, 2, 'YES', NULL::text),
                ('orders', 'discount_amount', 'numeric', NULL::integer, 10, 2, 'YES', NULL::text),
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

            IF expected_column.table_name = 'orders'
            AND expected_column.column_name IN ('subtotal_amount', 'discount_amount') THEN
                IF NOT (
                    (
                        actual_column.is_nullable = 'YES'
                        AND normalized_default IS NULL
                    )
                    OR (
                        actual_column.is_nullable = 'NO'
                        AND normalized_default = '0'
                    )
                ) THEN
                    RAISE EXCEPTION
                        'Column orders.% must be either nullable with no default or NOT NULL with default 0',
                        expected_column.column_name;
                END IF;
                CONTINUE;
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

    -- Numeric(10,2) can hold at most eight integer digits and two fractional
    -- digits. Historical subtotals are rejected rather than rounded or truncated.
    DO $$
    BEGIN
        IF current_setting('nexcart.confirm_legacy_order_source', true) = 'YES' THEN
            IF EXISTS (
                SELECT 1
                FROM nexcart_reconcile_order_baseline AS b
                WHERE b.line_total_sum IS NULL
                OR b.line_total_sum < 0
                OR b.line_total_sum > 99999999.99
                OR b.line_total_sum <> round(b.line_total_sum, 2)
            ) THEN
                RAISE EXCEPTION
                    'Calculated historical subtotal overflow or fractional scale incompatible with NUMERIC(10,2)';
            END IF;
        END IF;
    END;
    $$;

    -- Accept only an untouched default or an already-correct legacy accounting
    -- value. Never overwrite nonzero discounts or a recorded coupon code.
    DO $$
    BEGIN
        IF current_setting('nexcart.confirm_legacy_order_source', true) = 'YES' THEN
            IF EXISTS (
                SELECT 1
                FROM public.orders AS o
                JOIN nexcart_reconcile_order_baseline AS b
                ON b.order_id = o.id
                WHERE (
                    o.subtotal_amount IS NOT NULL
                    AND o.subtotal_amount IS DISTINCT FROM 0
                    AND o.subtotal_amount IS DISTINCT FROM b.line_total_sum
                )
                OR (
                        o.discount_amount IS NOT NULL
                        AND o.discount_amount IS DISTINCT FROM 0
                )
                OR o.coupon_code IS NOT NULL
            ) THEN
                RAISE EXCEPTION
                    'Existing order accounting values conflict with the approved legacy no-adjustment backfill';
            END IF;
        END IF;
    END;
    $$;

    -- Historical backfill is a separate explicitly approved data operation.
    -- With the default NO marker, this block performs no order-row UPDATE.
    DO $$
    BEGIN
        IF current_setting('nexcart.confirm_legacy_order_source', true) = 'YES' THEN
            UPDATE public.orders AS o
            SET
                subtotal_amount = b.line_total_sum,
                discount_amount = 0,
                coupon_code = NULL
            FROM nexcart_reconcile_order_baseline AS b
            WHERE b.order_id = o.id;

            ALTER TABLE public.orders
                ALTER COLUMN subtotal_amount SET DEFAULT 0,
                ALTER COLUMN subtotal_amount SET NOT NULL,
                ALTER COLUMN discount_amount SET DEFAULT 0,
                ALTER COLUMN discount_amount SET NOT NULL;
        END IF;
    END;
    $$;

    -- Catalog-based constraint reconciliation.  Names are not trusted as identity:
    -- equivalent constraints under unexpected names are retained, and a same-name
    -- but wrong constraint is rejected.  String expression text is used only after
    -- PostgreSQL has provided the catalog expression and constrained-column metadata.
    CREATE OR REPLACE FUNCTION pg_temp.nexcart_constraint_columns(constraint_oid OID)
    RETURNS TEXT[]
    LANGUAGE SQL
    STABLE
    AS $function$
        SELECT array_agg(a.attname ORDER BY k.ordinality)
        FROM pg_constraint AS c
        CROSS JOIN LATERAL unnest(c.conkey)
            WITH ORDINALITY AS k(attnum, ordinality)
        JOIN pg_attribute AS a
        ON a.attrelid = c.conrelid
        AND a.attnum = k.attnum
        WHERE c.oid = constraint_oid
    $function$;

    CREATE OR REPLACE FUNCTION pg_temp.nexcart_constraint_foreign_columns(
        constraint_oid OID
    )
    RETURNS TEXT[]
    LANGUAGE SQL
    STABLE
    AS $function$
        SELECT array_agg(a.attname ORDER BY k.ordinality)
        FROM pg_constraint AS c
        CROSS JOIN LATERAL unnest(c.confkey)
            WITH ORDINALITY AS k(attnum, ordinality)
        JOIN pg_attribute AS a
        ON a.attrelid = c.confrelid
        AND a.attnum = k.attnum
        WHERE c.oid = constraint_oid
    $function$;

    CREATE OR REPLACE FUNCTION pg_temp.nexcart_constraint_matches(
        constraint_oid OID,
        semantic_kind TEXT
    )
    RETURNS BOOLEAN
    LANGUAGE PLPGSQL
    STABLE
    AS $function$
    DECLARE
        c pg_constraint%ROWTYPE;
        expr TEXT;
        cols TEXT[];
    BEGIN
        SELECT * INTO c FROM pg_constraint WHERE oid = constraint_oid;
        IF NOT FOUND OR c.contype <> 'c'
        OR c.condeferrable OR c.condeferred OR NOT c.convalidated THEN
            RETURN FALSE;
        END IF;

        cols := pg_temp.nexcart_constraint_columns(constraint_oid);
        expr := pg_get_expr(c.conbin, c.conrelid, true);
        expr := regexp_replace(expr, '::[[:alnum:]_. ]*(character varying|text|numeric|integer|boolean|unknown)', '', 'g');
        expr := regexp_replace(
            expr,
            '[[:space:]]',
            '',
            'g'
        );
        expr := regexp_replace(expr, '\(\(([^()]*)\)::[^)]*\)', '(\1)', 'g');
        expr := regexp_replace(expr, 'ANY \(ARRAY\[', 'ANYARRAY[', 'g');
        expr := regexp_replace(expr, 'ANYARRAY', 'ANYARRAY', 'g');

        CASE semantic_kind
            WHEN 'wishlists_name' THEN
                RETURN cols = ARRAY['name']::text[]
                AND expr IN (
                        'length(btrim(name))>=1ANDlength(btrim(name))<=80',
                        '((length(btrim(name))>=1)AND(length(btrim(name))<=80))'
                );
            WHEN 'wishlist_product_positive' THEN
                RETURN cols = ARRAY['product_id']::text[]
                AND expr IN ('product_id>0', '(product_id>0)');
            WHEN 'order_accounting' THEN
                RETURN cols = ARRAY['subtotal_amount','discount_amount']::text[]
                AND expr IN (
                        '(subtotal_amount>=0ANDdiscount_amount>=0ANDdiscount_amount<=subtotal_amount)',
                        '(subtotal_amount>=0ANDdiscount_amount>=0ANDdiscount_amount<=subtotal_amount)',
                        'subtotal_amount>=0ANDdiscount_amount>=0ANDdiscount_amount<=subtotal_amount'
                );
            WHEN 'coupon_code_format' THEN
                RETURN cols = ARRAY['code']::text[]
                AND expr IN (
                        '(code~''^[A-Z0-9][A-Z0-9_-]{2,31}$''::text)',
                        '(code~''^[A-Z0-9][A-Z0-9_-]{2,31}$'')',
                        'code~''^[A-Z0-9][A-Z0-9_-]{2,31}$''',
                        '(code~''^[A-Z0-9][A-Z0-9_-]{2,31}$''::character varying)'
                );
            WHEN 'coupon_percentage_max' THEN
                RETURN cols = ARRAY['discount_type','discount_value']::text[]
                AND expr IN (
                        '(discount_type<>''percentage''ORdiscount_value<=100)',
                        '(discount_type<>''percentage''::character varyingORdiscount_value<=100)',
                        'discount_type<>''percentage''ORdiscount_value<=100'
                );
            WHEN 'coupon_fixed_or_percentage' THEN
                RETURN cols = ARRAY['discount_type']::text[]
                AND expr IN (
                        '(discount_type=''fixed''ORdiscount_type=''percentage'')',
                        '(discount_type=ANYARRAY[''fixed''::character varying,''percentage''::character varying])',
                        '(discount_type=ANY(ARRAY[''fixed''::character varying,''percentage''::character varying]))',
                        '(discount_type=ANY(ARRAY[''fixed'',''percentage'']))',
                        'discount_type=ANY(ARRAY[''fixed'',''percentage''])',
                        'discount_type=ANYARRAY[''fixed'',''percentage'']',
                        '(discount_typeIN(''fixed'',''percentage''))',
                        'discount_typeIN(''fixed'',''percentage'')'
                );
            WHEN 'coupon_discount_positive' THEN
                RETURN cols = ARRAY['discount_value']::text[]
                AND expr IN ('(discount_value>0)','discount_value>0');
            WHEN 'coupon_minimum' THEN
                RETURN cols = ARRAY['minimum_subtotal']::text[]
                AND expr IN ('(minimum_subtotal>=0)','minimum_subtotal>=0');
            WHEN 'coupon_max_redemptions' THEN
                RETURN cols = ARRAY['max_redemptions']::text[]
                AND expr IN (
                        '(max_redemptionsISNULLORmax_redemptions>0)',
                        'max_redemptionsISNULLORmax_redemptions>0'
                );
            WHEN 'coupon_customer_limit' THEN
                RETURN cols = ARRAY['per_customer_limit']::text[]
                AND expr IN ('(per_customer_limit>0)','per_customer_limit>0');
            WHEN 'coupon_expiry' THEN
                RETURN array_length(cols, 1) = 2
                AND cols @> ARRAY['starts_at','expires_at']::text[]
                AND cols <@ ARRAY['starts_at','expires_at']::text[]
                AND expr IN (
                        '((expires_atISNULL)OR(expires_at>starts_at))',
                        '(expires_atISNULL)OR(expires_at>starts_at)',
                        '(expires_atISNULLORexpires_at>starts_at)',
                        'expires_atISNULLORexpires_at>starts_at'
                );
            WHEN 'redemption_status' THEN
                RETURN cols = ARRAY['status']::text[]
                AND expr IN (
                        '(status=''reserved''ORstatus=''redeemed'')',
                        '(status=ANYARRAY[''reserved''::character varying,''redeemed''::character varying])',
                        '(status=ANY(ARRAY[''reserved''::character varying,''redeemed''::character varying]))',
                        '(status=ANY(ARRAY[''reserved'',''redeemed'']))',
                        'status=ANY(ARRAY[''reserved'',''redeemed''])',
                        'status=ANYARRAY[''reserved'',''redeemed'']',
                        '(statusIN(''reserved'',''redeemed''))',
                        'statusIN(''reserved'',''redeemed'')'
                );
            WHEN 'redemption_discount_positive' THEN
                RETURN cols = ARRAY['discount_amount']::text[]
                AND expr IN ('(discount_amount>0)','discount_amount>0');
            WHEN 'return_status' THEN
                RETURN cols = ARRAY['status']::text[]
                AND expr IN (
                        '(status=''pending''ORstatus=''refund_pending''ORstatus=''refunded''ORstatus=''refund_failed''ORstatus=''rejected'')',
                        '(status=ANYARRAY[''pending''::character varying,''refund_pending''::character varying,''refunded''::character varying,''refund_failed''::character varying,''rejected''::character varying])',
                        '(status=ANY(ARRAY[''pending''::character varying,''refund_pending''::character varying,''refunded''::character varying,''refund_failed''::character varying,''rejected''::character varying]))',
                        '(status=ANY(ARRAY[''pending'',''refund_pending'',''refunded'',''refund_failed'',''rejected'']))',
                        'status=ANY(ARRAY[''pending'',''refund_pending'',''refunded'',''refund_failed'',''rejected''])',
                        '(statusIN(''pending'',''refund_pending'',''refunded'',''refund_failed'',''rejected''))',
                        'statusIN(''pending'',''refund_pending'',''refunded'',''refund_failed'',''rejected'')'
                );
            WHEN 'return_reason_length' THEN
                RETURN cols = ARRAY['reason']::text[]
                AND expr IN (
                        'length(btrim(reason))>=3ANDlength(btrim(reason))<=80',
                        '(length(btrim(reason))>=3ANDlength(btrim(reason))<=80)'
                );
            WHEN 'return_details_length' THEN
                RETURN cols = ARRAY['details']::text[]
                AND expr IN (
                        'length(btrim(details))>=10ANDlength(btrim(details))<=2000',
                        '(length(btrim(details))>=10ANDlength(btrim(details))<=2000)'
                );
            ELSE
                RETURN FALSE;
        END CASE;
    END;
    $function$;

    DO $$
    DECLARE
        expected_constraint RECORD;
        rel_oid OID;
        constraint_oid OID;
        equivalent_oid OID;
        actual_type "char";
        constraint_row pg_constraint%ROWTYPE;
    BEGIN
        FOR expected_constraint IN
            SELECT *
            FROM (VALUES
                ('wishlists','wishlists_pkey','p','pkey_wishlist','PRIMARY KEY (id)'),
                ('wishlists','wishlists_user_id_fkey','f','fk_wishlist_user','FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE'),
                ('wishlists','ck_wishlists_name_length','c','wishlists_name','CHECK (length(btrim(name)) BETWEEN 1 AND 80)'),
                ('wishlist_items','wishlist_items_pkey','p','pkey_wishlist_item','PRIMARY KEY (id)'),
                ('wishlist_items','wishlist_items_wishlist_id_fkey','f','fk_wishlist_item_wishlist','FOREIGN KEY (wishlist_id) REFERENCES public.wishlists(id) ON DELETE CASCADE'),
                ('wishlist_items','wishlist_items_product_id_fkey','f','fk_wishlist_item_product','FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE'),
                ('wishlist_items','uq_wishlist_items_wishlist_product','u','unique_wishlist_product','UNIQUE (wishlist_id, product_id)'),
                ('wishlist_items','ck_wishlist_items_product_id_positive','c','wishlist_product_positive','CHECK (product_id > 0)'),
                ('orders','orders_user_id_fkey','f','fk_order_user','FOREIGN KEY (user_id) REFERENCES public.users(id)'),
                ('orders','ck_orders_subtotal_discount_nonnegative','c','order_accounting','CHECK (subtotal_amount >= 0 AND discount_amount >= 0 AND discount_amount <= subtotal_amount)'),
                ('coupons','ck_coupons_code_format','c','coupon_code_format','CHECK (code ~ ''^[A-Z0-9][A-Z0-9_-]{2,31}$'')'),
                ('coupons','ck_coupons_discount_type','c','coupon_fixed_or_percentage','CHECK (discount_type IN (''fixed'', ''percentage''))'),
                ('coupons','ck_coupons_discount_value_positive','c','coupon_discount_positive','CHECK (discount_value > 0)'),
                ('coupons','ck_coupons_percentage_max','c','coupon_percentage_max','CHECK (discount_type <> ''percentage'' OR discount_value <= 100)'),
                ('coupons','ck_coupons_minimum_subtotal','c','coupon_minimum','CHECK (minimum_subtotal >= 0)'),
                ('coupons','ck_coupons_max_redemptions','c','coupon_max_redemptions','CHECK (max_redemptions IS NULL OR max_redemptions > 0)'),
                ('coupons','ck_coupons_per_customer_limit','c','coupon_customer_limit','CHECK (per_customer_limit > 0)'),
                ('coupons','ck_coupons_expiry_after_start','c','coupon_expiry','CHECK (expires_at IS NULL OR expires_at > starts_at)'),
                ('coupons','coupons_created_by_admin_id_fkey','f','fk_coupon_created_by','FOREIGN KEY (created_by_admin_id) REFERENCES public.users(id) ON DELETE SET NULL'),
                ('coupon_redemptions','uq_coupon_redemptions_order','u','unique_coupon_redemption_order','UNIQUE (order_id)'),
                ('coupon_redemptions','coupon_redemptions_coupon_id_fkey','f','fk_coupon_redemption_coupon','FOREIGN KEY (coupon_id) REFERENCES public.coupons(id) ON DELETE RESTRICT'),
                ('coupon_redemptions','coupon_redemptions_user_id_fkey','f','fk_coupon_redemption_user','FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT'),
                ('coupon_redemptions','coupon_redemptions_order_id_fkey','f','fk_coupon_redemption_order','FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT'),
                ('coupon_redemptions','ck_coupon_redemptions_status','c','redemption_status','CHECK (status IN (''reserved'', ''redeemed''))'),
                ('coupon_redemptions','ck_coupon_redemptions_discount_positive','c','redemption_discount_positive','CHECK (discount_amount > 0)'),
                ('return_requests','uq_return_requests_payment_refund_id','u','unique_return_payment_refund','UNIQUE (payment_refund_id)'),
                ('return_requests','return_requests_payment_refund_id_fkey','f','fk_return_payment_refund','FOREIGN KEY (payment_refund_id) REFERENCES public.payment_refunds(id) ON DELETE RESTRICT'),
                ('return_requests','return_requests_order_id_fkey','f','fk_return_order','FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT'),
                ('return_requests','return_requests_user_id_fkey','f','fk_return_user','FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT'),
                ('return_requests','return_requests_decided_by_admin_id_fkey','f','fk_return_decided_by','FOREIGN KEY (decided_by_admin_id) REFERENCES public.users(id) ON DELETE SET NULL'),
                ('return_requests','ck_return_requests_status','c','return_status','CHECK (status IN (''pending'', ''refund_pending'', ''refunded'', ''refund_failed'', ''rejected''))'),
                ('return_requests','ck_return_requests_reason_length','c','return_reason_length','CHECK (length(trim(reason)) BETWEEN 3 AND 80)'),
                ('return_requests','ck_return_requests_details_length','c','return_details_length','CHECK (length(trim(details)) BETWEEN 10 AND 2000)')
            ) AS required(table_name, constraint_name, constraint_type, semantic_kind, clause)
        LOOP
            rel_oid := to_regclass(format('public.%I', expected_constraint.table_name));

            SELECT c.oid, c.contype
            INTO constraint_oid, actual_type
            FROM pg_constraint AS c
            WHERE c.conrelid = rel_oid
            AND c.conname = expected_constraint.constraint_name;

            IF constraint_oid IS NOT NULL THEN
                IF actual_type IS DISTINCT FROM expected_constraint.constraint_type THEN
                    RAISE EXCEPTION
                        'Constraint name %.% is already used by a different constraint type',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
                SELECT * INTO constraint_row
                FROM pg_constraint
                WHERE oid = constraint_oid;

                IF expected_constraint.constraint_type = 'c'
                AND NOT pg_temp.nexcart_constraint_matches(constraint_oid, expected_constraint.semantic_kind) THEN
                    RAISE EXCEPTION
                        'Constraint %.% has a conflicting or unvalidated definition',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
                IF expected_constraint.semantic_kind = 'unique_wishlist_product'
                AND (
                        actual_type <> 'u'
                        OR constraint_row.condeferrable
                        OR constraint_row.condeferred
                        OR pg_temp.nexcart_constraint_columns(constraint_oid) <>
                        ARRAY['wishlist_id','product_id']::text[]
                ) THEN
                    RAISE EXCEPTION
                        'Constraint %.% is not the expected wishlist uniqueness',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
                IF expected_constraint.semantic_kind = 'unique_coupon_redemption_order'
                AND (
                        actual_type <> 'u'
                        OR constraint_row.condeferrable
                        OR constraint_row.condeferred
                        OR pg_temp.nexcart_constraint_columns(constraint_oid) <>
                        ARRAY['order_id']::text[]
                ) THEN
                    RAISE EXCEPTION
                        'Constraint %.% is not the expected coupon-redemption uniqueness',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
                IF expected_constraint.semantic_kind = 'unique_return_payment_refund'
                AND (
                        actual_type <> 'u'
                        OR constraint_row.condeferrable
                        OR constraint_row.condeferred
                        OR pg_temp.nexcart_constraint_columns(constraint_oid) <>
                        ARRAY['payment_refund_id']::text[]
                ) THEN
                    RAISE EXCEPTION
                        'Constraint %.% is not the expected return payment-refund uniqueness',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
                IF expected_constraint.semantic_kind LIKE 'pkey_%'
                AND (
                        actual_type <> 'p'
                        OR NOT constraint_row.convalidated
                        OR pg_temp.nexcart_constraint_columns(constraint_oid) <>
                        ARRAY['id']::text[]
                ) THEN
                    RAISE EXCEPTION
                        'Constraint %.% is not the expected primary key',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
                IF expected_constraint.semantic_kind LIKE 'fk_%'
                AND (
                        actual_type <> 'f'
                        OR constraint_row.condeferrable
                        OR constraint_row.condeferred
                        OR NOT constraint_row.convalidated
                        OR NOT CASE expected_constraint.semantic_kind
                            WHEN 'fk_wishlist_user'
                            THEN constraint_row.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'c'
                            WHEN 'fk_wishlist_item_wishlist'
                            THEN constraint_row.confrelid = 'public.wishlists'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['wishlist_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'c'
                            WHEN 'fk_wishlist_item_product'
                            THEN constraint_row.confrelid = 'public.products'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['product_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'c'
                            WHEN 'fk_coupon_redemption_coupon'
                            THEN constraint_row.confrelid = 'public.coupons'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['coupon_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'r'
                            WHEN 'fk_coupon_redemption_user'
                            THEN constraint_row.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'r'
                            WHEN 'fk_coupon_redemption_order'
                            THEN constraint_row.confrelid = 'public.orders'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['order_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'r'
                            WHEN 'fk_return_payment_refund'
                            THEN constraint_row.confrelid = 'public.payment_refunds'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['payment_refund_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'r'
                            WHEN 'fk_return_order'
                            THEN constraint_row.confrelid = 'public.orders'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['order_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'r'
                            WHEN 'fk_return_user'
                            THEN constraint_row.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) =
                                ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) =
                                ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'r'
                            WHEN 'fk_order_user'
                            THEN constraint_row.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) = ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) = ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'a'
                            WHEN 'fk_coupon_created_by'
                            THEN constraint_row.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) = ARRAY['created_by_admin_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) = ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'n'
                            WHEN 'fk_return_decided_by'
                            THEN constraint_row.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(constraint_oid) = ARRAY['decided_by_admin_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(constraint_oid) = ARRAY['id']::text[]
                            AND constraint_row.confdeltype = 'n'
                            ELSE FALSE
                        END
                ) THEN
                    RAISE EXCEPTION
                        'Constraint %.% is not the expected foreign key',
                        expected_constraint.table_name, expected_constraint.constraint_name;
                END IF;
            ELSE
                equivalent_oid := NULL;

                IF expected_constraint.constraint_type = 'c' THEN
                    SELECT c.oid INTO equivalent_oid
                    FROM pg_constraint AS c
                    WHERE c.conrelid = rel_oid
                    AND pg_temp.nexcart_constraint_matches(c.oid, expected_constraint.semantic_kind)
                    LIMIT 1;
                ELSIF expected_constraint.semantic_kind IN (
                    'unique_wishlist_product',
                    'unique_coupon_redemption_order',
                    'unique_return_payment_refund'
                ) THEN
                    SELECT c.oid INTO equivalent_oid
                    FROM pg_constraint AS c
                    WHERE c.conrelid = rel_oid
                    AND c.contype = 'u'
                    AND NOT c.condeferrable
                    AND NOT c.condeferred
                    AND c.convalidated
                    AND pg_temp.nexcart_constraint_columns(c.oid) =
                        CASE expected_constraint.semantic_kind
                            WHEN 'unique_wishlist_product'
                                THEN ARRAY['wishlist_id','product_id']::text[]
                            WHEN 'unique_return_payment_refund'
                                THEN ARRAY['payment_refund_id']::text[]
                            ELSE ARRAY['order_id']::text[]
                        END
                    LIMIT 1;
                ELSIF expected_constraint.semantic_kind LIKE 'pkey_%' THEN
                    SELECT c.oid INTO equivalent_oid
                    FROM pg_constraint AS c
                    WHERE c.conrelid = rel_oid
                    AND c.contype = 'p'
                    AND c.convalidated
                    AND pg_temp.nexcart_constraint_columns(c.oid) =
                        ARRAY['id']::text[]
                    LIMIT 1;
                ELSIF expected_constraint.semantic_kind LIKE 'fk_%' THEN
                    SELECT c.oid INTO equivalent_oid
                    FROM pg_constraint AS c
                    WHERE c.conrelid = rel_oid
                    AND c.contype = 'f'
                    AND NOT c.condeferrable
                    AND c.convalidated
                    AND CASE expected_constraint.semantic_kind
                        WHEN 'fk_wishlist_user'
                            THEN c.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) =
                                ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) =
                                ARRAY['id']::text[]
                            AND c.confdeltype = 'c'
                        WHEN 'fk_wishlist_item_wishlist'
                            THEN c.confrelid = 'public.wishlists'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) =
                                ARRAY['wishlist_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) =
                                ARRAY['id']::text[]
                            AND c.confdeltype = 'c'
                        WHEN 'fk_wishlist_item_product'
                            THEN c.confrelid = 'public.products'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) =
                                ARRAY['product_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) =
                                ARRAY['id']::text[]
                            AND c.confdeltype = 'c'
                        WHEN 'fk_coupon_redemption_coupon'
                            THEN c.confrelid = 'public.coupons'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['coupon_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'r'
                        WHEN 'fk_coupon_redemption_user'
                            THEN c.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'r'
                        WHEN 'fk_coupon_redemption_order'
                            THEN c.confrelid = 'public.orders'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['order_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'r'
                        WHEN 'fk_return_payment_refund'
                            THEN c.confrelid = 'public.payment_refunds'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['payment_refund_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'r'
                        WHEN 'fk_return_order'
                            THEN c.confrelid = 'public.orders'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['order_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'r'
                        WHEN 'fk_return_user'
                            THEN c.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'r'
                        WHEN 'fk_order_user'
                            THEN c.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['user_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'a'
                        WHEN 'fk_coupon_created_by'
                            THEN c.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['created_by_admin_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'n'
                        WHEN 'fk_return_decided_by'
                            THEN c.confrelid = 'public.users'::regclass
                            AND pg_temp.nexcart_constraint_columns(c.oid) = ARRAY['decided_by_admin_id']::text[]
                            AND pg_temp.nexcart_constraint_foreign_columns(c.oid) = ARRAY['id']::text[]
                            AND c.confdeltype = 'n'
                        ELSE FALSE
                    END
                    LIMIT 1;
                END IF;

                IF equivalent_oid IS NULL THEN
                    IF expected_constraint.constraint_type IN ('c','f') THEN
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

                    SELECT c.oid INTO constraint_oid
                    FROM pg_constraint AS c
                    WHERE c.conrelid = rel_oid
                    AND c.conname = expected_constraint.constraint_name;
                ELSE
                    constraint_oid := equivalent_oid;
                END IF;
            END IF;

            IF expected_constraint.constraint_type IN ('c','f') THEN
                IF EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE oid = constraint_oid AND NOT convalidated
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
        key_attnums SMALLINT[];
        key_collations OID[];
        key_opclasses OID[];
        key_options SMALLINT[];
        expected_key_1_attnum SMALLINT;
        expected_key_2_attnum SMALLINT;
        expected_key_1_type OID;
        expected_key_2_type OID;
        expected_key_1_collation OID;
        expected_key_2_collation OID;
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
                ('coupon_redemptions', 'ix_coupon_redemptions_coupon_user', FALSE, 2, 'coupon_id', 'user_id', NULL::text, 'CREATE INDEX ix_coupon_redemptions_coupon_user ON public.coupon_redemptions USING btree (coupon_id, user_id)'),
                ('return_requests', 'ix_return_requests_status_created', FALSE, 2, 'status', 'created_at', NULL::text, 'CREATE INDEX ix_return_requests_status_created ON public.return_requests USING btree (status, created_at)'),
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

            -- Accept an equivalent index under an unexpected name, without creating
            -- a duplicate.  Catalog key expressions and predicates remain the source
            -- of truth; rendered CREATE INDEX text is not used for equivalence.
            IF index_oid IS NULL THEN
                SELECT i.indexrelid
                INTO index_oid
                FROM pg_index AS i
                JOIN pg_class AS idx ON idx.oid = i.indexrelid
                JOIN pg_am AS am ON am.oid = idx.relam
                WHERE i.indrelid =
                    to_regclass(format('public.%I', expected_index.table_name))
                AND i.indisvalid
                AND i.indisready
                AND i.indislive
                AND i.indisunique = expected_index.is_unique
                AND NOT i.indisprimary
                AND i.indnkeyatts = expected_index.key_count
                AND i.indnatts = expected_index.key_count
                AND am.amname = 'btree'
                LIMIT 1;

                IF index_oid IS NULL THEN
                    index_oid := NULL;
                ELSE
                    -- The generic lookup above only narrows candidates.  The existing
                    -- key/predicate validation below remains authoritative.
                    NULL;
                END IF;
            END IF;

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

            SELECT
                i.indkey::smallint[],
                i.indcollation::oid[],
                i.indclass::oid[],
                i.indoption::smallint[]
            INTO
                key_attnums,
                key_collations,
                key_opclasses,
                key_options
            FROM pg_index AS i
            WHERE i.indexrelid = index_oid;

            IF EXISTS (
                SELECT 1
                FROM unnest(key_collations) AS collation_entry(collation_oid)
                WHERE collation_entry.collation_oid <> 0
                AND NOT EXISTS (
                        SELECT 1
                        FROM pg_collation AS catalog_collation
                        WHERE catalog_collation.oid = collation_entry.collation_oid
                )
            ) THEN
                RAISE EXCEPTION
                    'Index public.% references an unknown collation',
                    expected_index.index_name;
            END IF;

            IF expected_index.key_1 IN ('lower((code))', 'lower((name))') THEN
                expected_key_1_attnum := 0;
                expected_key_1_type := 'text'::regtype;
                SELECT a.attcollation
                INTO expected_key_1_collation
                FROM pg_attribute AS a
                WHERE a.attrelid =
                    to_regclass(format('public.%I', expected_index.table_name))
                AND a.attname = CASE expected_index.key_1
                        WHEN 'lower((code))' THEN 'code'
                        ELSE 'name'
                    END;
            ELSE
                SELECT a.attnum, a.atttypid, a.attcollation
                INTO expected_key_1_attnum,
                    expected_key_1_type,
                    expected_key_1_collation
                FROM pg_attribute AS a
                WHERE a.attrelid =
                    to_regclass(format('public.%I', expected_index.table_name))
                AND a.attname = expected_index.key_1
                AND NOT a.attisdropped;
            END IF;

            IF expected_index.key_2 IS NOT NULL THEN
                IF expected_index.key_2 = 'lower((name))' THEN
                    expected_key_2_attnum := 0;
                    expected_key_2_type := 'text'::regtype;
                    SELECT a.attcollation
                    INTO expected_key_2_collation
                    FROM pg_attribute AS a
                    WHERE a.attrelid =
                        to_regclass(format('public.%I', expected_index.table_name))
                    AND a.attname = 'name'
                    AND NOT a.attisdropped;
                ELSE
                    SELECT a.attnum, a.atttypid, a.attcollation
                    INTO expected_key_2_attnum,
                        expected_key_2_type,
                        expected_key_2_collation
                    FROM pg_attribute AS a
                    WHERE a.attrelid =
                        to_regclass(format('public.%I', expected_index.table_name))
                    AND a.attname = expected_index.key_2
                    AND NOT a.attisdropped;
                END IF;
            END IF;

            IF key_attnums[0] IS DISTINCT FROM expected_key_1_attnum
            OR key_collations[0] IS DISTINCT FROM expected_key_1_collation
            OR key_options[0] IS DISTINCT FROM 0 THEN
                RAISE EXCEPTION
                    'Index public.% has an unexpected first-key collation, key attribute, or sort option',
                    expected_index.index_name;
            END IF;

            IF expected_index.key_2 IS NOT NULL
            AND (
                    key_attnums[1] IS DISTINCT FROM expected_key_2_attnum
                    OR key_collations[1] IS DISTINCT FROM expected_key_2_collation
                    OR key_options[1] IS DISTINCT FROM 0
            ) THEN
                RAISE EXCEPTION
                    'Index public.% has an unexpected second-key collation, key attribute, or sort option',
                    expected_index.index_name;
            END IF;

            IF EXISTS (
                SELECT 1
                FROM unnest(key_opclasses) WITH ORDINALITY AS key(opclass_oid, position)
                JOIN pg_opclass AS opc ON opc.oid = key.opclass_oid
                JOIN pg_am AS am ON am.oid = opc.opcmethod
                WHERE key.position <= expected_index.key_count
                AND (
                        am.amname <> 'btree'
                        OR NOT opc.opcdefault
                        OR (
                            key.position = 1
                            AND opc.opcintype <> expected_key_1_type
                            AND NOT (
                                expected_key_1_type = 'character varying'::regtype
                                AND opc.opcintype = 'text'::regtype
                            )
                        )
                        OR (
                            key.position = 2
                            AND opc.opcintype <> expected_key_2_type
                            AND NOT (
                                expected_key_2_type = 'character varying'::regtype
                                AND opc.opcintype = 'text'::regtype
                            )
                        )
                )
            ) THEN
                RAISE EXCEPTION
                    'Index public.% has an unexpected operator class',
                    expected_index.index_name;
            END IF;

            actual_key := pg_get_indexdef(index_oid, 1, true);
            actual_key := regexp_replace(
                actual_key,
                '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                '',
                'g'
            );
            actual_key := regexp_replace(
                actual_key,
                '[[:space:]]',
                '',
                'g'
            );
            IF NOT (
                (expected_index.key_1 = 'lower((code))'
                AND actual_key IN ('lower(code)', 'lower((code))', 'lower(code::text)', 'lower((code)::text)'))
                OR (expected_index.key_1 = 'lower((name))'
                AND actual_key IN ('lower(name)', 'lower((name))', 'lower(name::text)', 'lower((name)::text)'))
                OR (actual_key = expected_index.key_1)
            ) THEN
                RAISE EXCEPTION
                    'Index public.% has an unexpected expression key: %',
                    expected_index.index_name,
                    actual_key;
            END IF;

            IF expected_index.key_2 IS NOT NULL THEN
                actual_key := pg_get_indexdef(index_oid, 2, true);
                actual_key := regexp_replace(
                    actual_key,
                    '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                    '',
                    'g'
                );
                actual_key := regexp_replace(
                    actual_key,
                    '[[:space:]]',
                    '',
                    'g'
                );
                IF expected_index.key_2 = 'lower((name))' THEN
                    IF actual_key NOT IN (
                        'lower(name)',
                        'lower((name))',
                        'lower(name::text)',
                        'lower((name)::text)'
                    ) THEN
                        RAISE EXCEPTION
                            'Index public.% has an unexpected second key: %',
                            expected_index.index_name,
                            actual_key;
                    END IF;
                ELSIF actual_key <> expected_index.key_2 THEN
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

                actual_predicate := regexp_replace(
                    actual_predicate,
                    '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                    '',
                    'g'
                );
                actual_predicate := regexp_replace(
                    actual_predicate,
                    '[[:space:]]',
                    '',
                    'g'
                );

                IF expected_index.predicate = 'is_default' THEN
                    IF actual_predicate NOT IN ('is_default', '(is_default=true)', '(is_default=TRUE)', 'is_default=TRUE') THEN
                        RAISE EXCEPTION
                            'Index public.% has an unexpected partial predicate: %',
                            expected_index.index_name,
                            actual_predicate;
                    END IF;
                ELSE
                    IF actual_predicate NOT IN (
                        '(status<>''rejected''::character varying)',
                        '(status<>''rejected'')',
                        'status<>''rejected''',
                        '(status<>''rejected''::text)'
                    ) THEN
                        RAISE EXCEPTION
                            'Index public.% has an unexpected partial predicate: %',
                            expected_index.index_name,
                            actual_predicate;
                    END IF;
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
        initially_deferred BOOLEAN;
        is_validated BOOLEAN;
    BEGIN
        IF EXISTS (
            SELECT 1
            FROM pg_constraint AS c
            WHERE c.conrelid = 'public.return_requests'::regclass
            AND c.conname = 'uq_return_requests_order'
            AND (
                c.contype <> 'u'
                OR c.condeferrable
                OR c.condeferred
                OR NOT c.convalidated
                OR pg_temp.nexcart_constraint_columns(c.oid) <>
                    ARRAY['order_id']::text[]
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

            IF EXISTS (
                SELECT 1
                FROM pg_index AS i
                JOIN pg_class AS idx ON idx.oid = i.indexrelid
                JOIN pg_am AS am ON am.oid = idx.relam
                WHERE i.indexrelid = unconditional_oid
                AND (NOT i.indisvalid OR NOT i.indisready OR NOT i.indislive
                    OR NOT i.indisunique OR i.indpred IS NOT NULL
                    OR i.indnkeyatts <> 1 OR i.indnatts <> 1
                    OR am.amname <> 'btree')
            ) THEN
                RAISE EXCEPTION
                    'uq_return_requests_order index definition is not the audited unconditional btree index';
            END IF;

            SELECT c.oid, c.conname, c.contype, c.condeferrable, c.condeferred, c.convalidated
            INTO constraint_oid, constraint_name, constraint_type, is_deferrable, initially_deferred, is_validated
            FROM pg_constraint AS c
            WHERE c.conindid = unconditional_oid;

            IF constraint_oid IS NOT NULL THEN
                IF constraint_name <> 'uq_return_requests_order'
                OR constraint_type <> 'u'
                OR is_deferrable
                OR initially_deferred
                OR NOT is_validated
                OR pg_temp.nexcart_constraint_columns(constraint_oid) <>
                    ARRAY['order_id']::text[] THEN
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

        IF current_setting('nexcart.confirm_legacy_order_source', true) = 'YES' THEN
            IF EXISTS (
                SELECT 1
                FROM information_schema.columns AS c
                WHERE c.table_schema = 'public'
                AND c.table_name = 'orders'
                AND c.column_name IN ('subtotal_amount', 'discount_amount')
                AND (
                        c.is_nullable IS DISTINCT FROM 'NO'
                        OR regexp_replace(
                            regexp_replace(
                                lower(c.column_default),
                                '::[[:space:]]*(character varying|text|numeric|integer|boolean)',
                                '',
                                'g'
                            ),
                            '[[:space:]()]',
                            '',
                            'g'
                        ) IS DISTINCT FROM '0'
                )
            ) THEN
                RAISE EXCEPTION
                    'Approved accounting backfill did not establish NOT NULL columns with default 0';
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
