import re
import unittest
from pathlib import Path


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_10_add_chat_tables.sql"
)


class ChatMigrationStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = re.sub(
            r"--[^\n]*",
            "",
            MIGRATION_PATH.read_text(encoding="utf-8"),
        ).lower()

    def test_creates_owned_chat_sessions_and_messages(self):
        self.assertIn("create table if not exists public.chat_sessions", self.sql)
        self.assertIn("create table if not exists public.chat_messages", self.sql)
        self.assertIn("user_id integer not null", self.sql)
        self.assertIn("references public.users(id)", self.sql)
        self.assertIn(
            "foreign key (session_id, user_id)",
            self.sql,
        )
        self.assertIn(
            "references public.chat_sessions (session_id, user_id)",
            self.sql,
        )
        self.assertIn("check (role in ('user', 'assistant'))", self.sql)

    def test_migration_is_guarded_transactional_and_verifies_constraints(self):
        self.assertIn("begin;", self.sql)
        self.assertIn("commit;", self.sql)
        self.assertIn(
            "current_database() is distinct from 'marketnest_db'",
            self.sql,
        )
        self.assertIn("post-migration contract failed", self.sql)
        self.assertIn("chat_sessions_pkey", self.sql)
        self.assertIn("fk_chat_messages_session_owner", self.sql)

    def test_creates_per_user_rate_limit_storage_and_required_indexes(self):
        self.assertIn(
            "create table if not exists public.chat_rate_limits",
            self.sql,
        )
        self.assertIn("request_count integer not null", self.sql)
        self.assertIn(
            "ix_chat_messages_user_session_created",
            self.sql,
        )
        self.assertIn("ix_chat_sessions_user_updated", self.sql)

    def test_does_not_drop_or_mutate_existing_commerce_data(self):
        self.assertIsNone(
            re.search(
                r"\b(?:drop|truncate|delete\s+from|update\s+users)\b",
                self.sql,
            )
        )


if __name__ == "__main__":
    unittest.main()
