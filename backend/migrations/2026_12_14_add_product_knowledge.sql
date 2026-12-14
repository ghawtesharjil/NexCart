BEGIN;

SET LOCAL search_path = pg_catalog, public;

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

DO $preflight$
DECLARE
    vector_schema TEXT;
BEGIN
    IF to_regclass('public.products') IS NULL THEN
        RAISE EXCEPTION 'Required public.products table is missing';
    END IF;

    SELECT namespace.nspname
    INTO vector_schema
    FROM pg_extension AS extension
    JOIN pg_namespace AS namespace
        ON namespace.oid = extension.extnamespace
    WHERE extension.extname = 'vector';

    IF vector_schema IS DISTINCT FROM 'public'
    OR to_regtype('public.vector') IS NULL THEN
        RAISE EXCEPTION
            'The vector extension must be installed in the public schema';
    END IF;

    IF to_regclass('public.product_knowledge') IS NOT NULL THEN
        RAISE EXCEPTION
            'public.product_knowledge already exists; inspect it before proceeding';
    END IF;
END;
$preflight$;

CREATE TABLE public.product_knowledge (
    id SERIAL NOT NULL,
    product_id INTEGER NULL,
    doc_type VARCHAR(16) NOT NULL,
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    in_stock BOOLEAN NOT NULL DEFAULT TRUE,
    embedding public.vector(384) NOT NULL,
    CONSTRAINT pk_product_knowledge PRIMARY KEY (id),
    CONSTRAINT fk_product_knowledge_product
        FOREIGN KEY (product_id)
        REFERENCES public.products(id)
        ON DELETE SET NULL,
    CONSTRAINT ck_product_knowledge_doc_type
        CHECK (doc_type IN ('product', 'policy'))
);

CREATE INDEX ix_product_knowledge_id
    ON public.product_knowledge (id);
CREATE INDEX ix_product_knowledge_product_id
    ON public.product_knowledge (product_id);
CREATE INDEX ix_product_knowledge_doc_type
    ON public.product_knowledge (doc_type);

COMMIT;
