-- Destructively remove chatbot history, embeddings, and pgvector-owned data.
-- Apply only after backing up any data that must be retained.

BEGIN;

SET LOCAL search_path = pg_catalog, public;

DROP TABLE IF EXISTS public.chat_messages;
DROP TABLE IF EXISTS public.chat_rate_limits;
DROP TABLE IF EXISTS public.chat_sessions;
DROP TABLE IF EXISTS public.rag_chunks;
DROP TABLE IF EXISTS public.product_knowledge;
DROP TABLE IF EXISTS public.product_embeddings;

-- Intentionally omit CASCADE so unexpected external dependencies stop the
-- migration rather than being silently removed.
DROP EXTENSION IF EXISTS vector;

COMMIT;
