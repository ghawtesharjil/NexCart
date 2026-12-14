import re
import unittest
from pathlib import Path


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_15_add_order_delivery_fee.sql"
)


class OrderDeliveryFeeMigrationStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = re.sub(
            r"--[^\n]*",
            "",
            MIGRATION_PATH.read_text(encoding="utf-8"),
        )

    def test_adds_delivery_fee_idempotently_without_rewriting_existing_totals(self):
        self.assertIn(
            "ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(10, 2) NOT NULL DEFAULT 0",
            self.sql,
        )
        self.assertNotRegex(
            self.sql,
            r"\b(?:UPDATE|DELETE|DROP|TRUNCATE)\b",
        )
        self.assertNotRegex(
            self.sql,
            r"\btotal_amount\s*=",
        )


if __name__ == "__main__":
    unittest.main()
