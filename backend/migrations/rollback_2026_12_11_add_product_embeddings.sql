BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $preflight$
BEGIN
    IF current_database() IS DISTINCT FROM 'marketnest_reconciliation_test' THEN
        RAISE EXCEPTION
            'Wrong database: connected to %, expected marketnest_reconciliation_test',
            current_database();
    END IF;

    IF to_regclass('public.product_embeddings') IS NULL THEN
        RAISE EXCEPTION 'public.product_embeddings does not exist';
    END IF;
END;
$preflight$;

DROP TABLE public.product_embeddings;

COMMIT;
