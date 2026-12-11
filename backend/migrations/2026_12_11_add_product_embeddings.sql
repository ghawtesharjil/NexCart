BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $preflight$
DECLARE
    vector_schema TEXT;
BEGIN
    IF current_database() IS DISTINCT FROM 'marketnest_reconciliation_test' THEN
        RAISE EXCEPTION
            'Wrong database: connected to %, expected marketnest_reconciliation_test',
            current_database();
    END IF;

    IF to_regclass('public.products') IS NULL THEN
        RAISE EXCEPTION 'Required public.products table is missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'products'
        AND column_name = 'id'
        AND data_type = 'integer'
        AND is_nullable = 'NO'
    ) THEN
        RAISE EXCEPTION
            'public.products.id must be a non-null integer';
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

    IF to_regclass('public.product_embeddings') IS NOT NULL THEN
        RAISE EXCEPTION
            'public.product_embeddings already exists; inspect it before proceeding';
    END IF;
END;
$preflight$;

CREATE TABLE public.product_embeddings (
    product_id INTEGER NOT NULL,
    model_id VARCHAR(255) NOT NULL,
    embedding_dimensions SMALLINT NOT NULL,
    content_fingerprint VARCHAR(64) NOT NULL,
    embedding public.vector(384) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_product_embeddings
        PRIMARY KEY (product_id, model_id),
    CONSTRAINT fk_product_embeddings_product
        FOREIGN KEY (product_id)
        REFERENCES public.products(id)
        ON DELETE CASCADE,
    CONSTRAINT ck_product_embeddings_dimensions
        CHECK (embedding_dimensions = 384)
);

COMMIT;
