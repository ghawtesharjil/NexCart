BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $preflight$
BEGIN
    IF to_regclass('public.product_knowledge') IS NULL THEN
        RAISE EXCEPTION 'public.product_knowledge does not exist';
    END IF;
END;
$preflight$;

DROP TABLE public.product_knowledge;

COMMIT;
