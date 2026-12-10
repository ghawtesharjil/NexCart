import re
import unittest
from pathlib import Path


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_10_add_customer_history_columns.sql"
)


class CustomerHistoryMigrationStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = MIGRATION_PATH.read_text(encoding="utf-8")
        cls.sql = re.sub(r"--[^\n]*", "", cls.migration)

    def test_is_transactional_and_guarded_to_the_approved_database(self):
        self.assertIn("BEGIN;", self.sql)
        self.assertIn("COMMIT;", self.sql)
        self.assertIn(
            "current_database() IS DISTINCT FROM 'marketnest_db'",
            self.sql,
        )

    def test_adds_only_the_five_nullable_history_columns(self):
        expected_ddl = (
            "ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL",
            "ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL",
            "ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32) NULL",
            "ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL",
            "ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL",
        )
        for statement in expected_ddl:
            with self.subTest(statement=statement):
                self.assertIn(statement, self.sql)
        self.assertEqual(self.sql.count("ADD COLUMN IF NOT EXISTS"), 5)

    def test_has_no_data_mutation_or_destructive_ddl(self):
        forbidden = re.compile(
            r"\b(?:INSERT|UPDATE|DELETE|TRUNCATE|DROP|RENAME)\b"
            r"|\bCREATE\s+(?:TABLE|INDEX)\b"
            r"|\bADD\s+CONSTRAINT\b",
            re.IGNORECASE,
        )
        self.assertIsNone(forbidden.search(self.sql))

    def test_preflights_existing_column_contracts_and_verifies_afterward(self):
        self.assertEqual(self.sql.count("FROM information_schema.columns"), 2)
        self.assertIn("incompatible type or nullability", self.sql)
        self.assertIn("Post-migration contract failed", self.sql)
        self.assertIn("to_regclass('public.orders')", self.sql)
        self.assertIn("to_regclass('public.return_requests')", self.sql)


if __name__ == "__main__":
    unittest.main()
