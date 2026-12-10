-- Add backend-owned chat sessions, messages, and per-user rate-limit storage.

BEGIN;

SET LOCAL search_path = pg_catalog, public;

DO $preflight$
DECLARE
    expected_column RECORD;
    existing_column RECORD;
BEGIN
    IF current_database() IS DISTINCT FROM 'marketnest_db' THEN
        RAISE EXCEPTION
            'Wrong database: connected to %, expected marketnest_db',
            current_database();
    END IF;

    IF to_regclass('public.users') IS NULL THEN
        RAISE EXCEPTION 'Required public.users table is missing';
    END IF;

    FOR expected_column IN
        SELECT *
        FROM (VALUES
            ('chat_sessions', 'session_id', 'character varying', 36, 'NO'),
            ('chat_sessions', 'user_id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_sessions', 'created_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_sessions', 'updated_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_messages', 'id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_messages', 'user_id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_messages', 'session_id', 'character varying', 36, 'NO'),
            ('chat_messages', 'role', 'character varying', 16, 'NO'),
            ('chat_messages', 'content', 'text', NULL::INTEGER, 'NO'),
            ('chat_messages', 'created_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_rate_limits', 'user_id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_rate_limits', 'window_started_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_rate_limits', 'request_count', 'integer', NULL::INTEGER, 'NO')
        ) AS required(
            table_name,
            column_name,
            data_type,
            character_length,
            is_nullable
        )
    LOOP
        SELECT
            c.data_type,
            c.character_maximum_length::INTEGER AS character_length,
            c.is_nullable
        INTO existing_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
        AND c.table_name = expected_column.table_name
        AND c.column_name = expected_column.column_name;

        IF FOUND
        AND (
            existing_column.data_type IS DISTINCT FROM expected_column.data_type
            OR existing_column.character_length
                IS DISTINCT FROM expected_column.character_length
            OR existing_column.is_nullable
                IS DISTINCT FROM expected_column.is_nullable
        ) THEN
            RAISE EXCEPTION
                'Existing public.%.% has an incompatible type or nullability',
                expected_column.table_name,
                expected_column.column_name;
        END IF;
    END LOOP;
END;
$preflight$;

CREATE TABLE IF NOT EXISTS public.chat_sessions (
    session_id VARCHAR(36) PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_chat_sessions_session_user UNIQUE (session_id, user_id),
    CONSTRAINT fk_chat_sessions_user
        FOREIGN KEY (user_id)
        REFERENCES public.users(id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    session_id VARCHAR(36) NOT NULL,
    role VARCHAR(16) NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_chat_messages_user
        FOREIGN KEY (user_id)
        REFERENCES public.users(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_chat_messages_session_owner
        FOREIGN KEY (session_id, user_id)
        REFERENCES public.chat_sessions (session_id, user_id)
        ON DELETE CASCADE,
    CONSTRAINT ck_chat_messages_role
        CHECK (role IN ('user', 'assistant'))
);

CREATE TABLE IF NOT EXISTS public.chat_rate_limits (
    user_id INTEGER PRIMARY KEY,
    window_started_at TIMESTAMPTZ NOT NULL,
    request_count INTEGER NOT NULL,
    CONSTRAINT fk_chat_rate_limits_user
        FOREIGN KEY (user_id)
        REFERENCES public.users(id)
        ON DELETE CASCADE,
    CONSTRAINT ck_chat_rate_limits_request_count
        CHECK (request_count >= 0)
);

CREATE INDEX IF NOT EXISTS ix_chat_sessions_user_id
    ON public.chat_sessions (user_id);
CREATE INDEX IF NOT EXISTS ix_chat_sessions_user_updated
    ON public.chat_sessions (user_id, updated_at);
CREATE INDEX IF NOT EXISTS ix_chat_messages_user_id
    ON public.chat_messages (user_id);
CREATE INDEX IF NOT EXISTS ix_chat_messages_session_id
    ON public.chat_messages (session_id);
CREATE INDEX IF NOT EXISTS ix_chat_messages_session_created
    ON public.chat_messages (session_id, created_at, id);
CREATE INDEX IF NOT EXISTS ix_chat_messages_user_session_created
    ON public.chat_messages (user_id, session_id, created_at);

DO $verify$
DECLARE
    expected_column RECORD;
    actual_column RECORD;
BEGIN
    FOR expected_column IN
        SELECT *
        FROM (VALUES
            ('chat_sessions', 'session_id', 'character varying', 36, 'NO'),
            ('chat_sessions', 'user_id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_sessions', 'created_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_sessions', 'updated_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_messages', 'id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_messages', 'user_id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_messages', 'session_id', 'character varying', 36, 'NO'),
            ('chat_messages', 'role', 'character varying', 16, 'NO'),
            ('chat_messages', 'content', 'text', NULL::INTEGER, 'NO'),
            ('chat_messages', 'created_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_rate_limits', 'user_id', 'integer', NULL::INTEGER, 'NO'),
            ('chat_rate_limits', 'window_started_at', 'timestamp with time zone', NULL::INTEGER, 'NO'),
            ('chat_rate_limits', 'request_count', 'integer', NULL::INTEGER, 'NO')
        ) AS required(
            table_name,
            column_name,
            data_type,
            character_length,
            is_nullable
        )
    LOOP
        SELECT
            c.data_type,
            c.character_maximum_length::INTEGER AS character_length,
            c.is_nullable
        INTO actual_column
        FROM information_schema.columns AS c
        WHERE c.table_schema = 'public'
        AND c.table_name = expected_column.table_name
        AND c.column_name = expected_column.column_name;

        IF NOT FOUND
        OR actual_column.data_type IS DISTINCT FROM expected_column.data_type
        OR actual_column.character_length
            IS DISTINCT FROM expected_column.character_length
        OR actual_column.is_nullable
            IS DISTINCT FROM expected_column.is_nullable THEN
            RAISE EXCEPTION
                'Post-migration contract failed for public.%.%',
                expected_column.table_name,
                expected_column.column_name;
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_sessions'::REGCLASS
        AND conname = 'chat_sessions_pkey'
        AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_sessions'::REGCLASS
        AND conname = 'uq_chat_sessions_session_user'
        AND contype = 'u'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_messages'::REGCLASS
        AND conname = 'chat_messages_pkey'
        AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_rate_limits'::REGCLASS
        AND conname = 'chat_rate_limits_pkey'
        AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_sessions'::REGCLASS
        AND conname = 'fk_chat_sessions_user'
        AND contype = 'f'
        AND confdeltype = 'c'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_messages'::REGCLASS
        AND conname = 'fk_chat_messages_user'
        AND contype = 'f'
        AND confdeltype = 'c'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_messages'::REGCLASS
        AND conname = 'fk_chat_messages_session_owner'
        AND contype = 'f'
        AND confdeltype = 'c'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_messages'::REGCLASS
        AND conname = 'ck_chat_messages_role'
        AND contype = 'c'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_rate_limits'::REGCLASS
        AND conname = 'fk_chat_rate_limits_user'
        AND contype = 'f'
        AND confdeltype = 'c'
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.chat_rate_limits'::REGCLASS
        AND conname = 'ck_chat_rate_limits_request_count'
        AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Post-migration chat constraint contract failed';
    END IF;
END;
$verify$;

COMMIT;
