BEGIN;

SET LOCAL search_path = pg_catalog, public;

DROP INDEX IF EXISTS public.ix_product_knowledge_fts;

COMMIT;
