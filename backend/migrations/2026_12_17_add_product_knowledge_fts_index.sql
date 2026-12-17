BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $preflight$
BEGIN
    IF to_regclass('public.product_knowledge') IS NULL THEN
        RAISE EXCEPTION 'Required public.product_knowledge table is missing';
    END IF;
END;
$preflight$;

CREATE INDEX IF NOT EXISTS ix_product_knowledge_fts
    ON public.product_knowledge
    USING GIN (
        to_tsvector(
            'english',
            coalesce(title, '') || ' ' || coalesce(content, '')
        )
    );

COMMIT;
