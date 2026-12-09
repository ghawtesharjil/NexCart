import re
import unittest
from pathlib import Path


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_09_add_mvp_checkout_columns.sql"
)


class MvpCheckoutMigrationStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = MIGRATION_PATH.read_text(encoding="utf-8")
        cls.sql = re.sub(r"--[^\n]*", "", cls.migration)

    def test_is_a_separate_guarded_transaction_for_disposable_database(self):
        self.assertIn("BEGIN;", self.sql)
        self.assertIn("COMMIT;", self.sql)
        self.assertIn(
            "current_database() IS DISTINCT FROM 'marketnest_reconciliation_test'",
            self.sql,
        )
        self.assertNotIn("2026_12_08_reconcile_phase5_phase6_schema.sql", self.sql)

    def test_adds_only_four_nullable_order_columns(self):
        expected_ddl = (
            "ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL",
            "ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL",
            "ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32) NULL",
            "ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL",
        )
        for statement in expected_ddl:
            with self.subTest(statement=statement):
                self.assertIn(statement, self.sql)

        self.assertEqual(self.sql.count("ADD COLUMN IF NOT EXISTS"), 4)

    def test_no_data_backfill_or_destructive_ddl(self):
        forbidden = re.compile(
            r"\b(?:INSERT|UPDATE|DELETE|TRUNCATE|DROP|RENAME)\b"
            r"|\bCREATE\s+(?:TABLE|INDEX)\b"
            r"|\bADD\s+CONSTRAINT\b",
            re.IGNORECASE,
        )
        self.assertIsNone(forbidden.search(self.sql))

    def test_required_existing_mvp_tables_and_columns_are_preflighted(self):
        for table_name in (
            "users",
            "products",
            "carts",
            "cart_items",
            "orders",
            "order_items",
            "order_status_events",
            "notifications",
        ):
            self.assertIn(f"'{table_name}'", self.sql)

        for column_name in (
            "hashed_password",
            "vendor_status",
            "image_public_id",
            "shipping_address",
            "razorpay_order_id",
            "razorpay_payment_id",
            "line_total",
            "actor_user_id",
            "read_at",
        ):
            self.assertIn(f"'{column_name}'", self.sql)

    def test_pre_and_post_migration_verification_queries_are_present(self):
        self.assertGreaterEqual(
            self.sql.count("SELECT current_database() AS database_name"),
            2,
        )
        self.assertGreaterEqual(
            self.sql.count(
                "SELECT id, total_amount, status, payment_status, created_at, updated_at"
            ),
            2,
        )
        self.assertIn("FROM information_schema.columns", self.sql)

    def test_does_not_change_payment_or_historical_order_state(self):
        self.assertIn("razorpay_order_id", self.sql)
        self.assertIn("razorpay_payment_id", self.sql)
        self.assertIn("payment_status", self.sql)
        self.assertIn("status", self.sql)
        self.assertIsNone(
            re.search(
                r"\bALTER\s+TABLE\s+public\.orders\b[^;]*"
                r"\b(?:total_amount|status|payment_status|razorpay_order_id|razorpay_payment_id)\b",
                self.sql,
                re.IGNORECASE | re.DOTALL,
            )
        )


if __name__ == "__main__":
    unittest.main()
