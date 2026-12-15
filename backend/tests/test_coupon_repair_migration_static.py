from pathlib import Path
import re
import unittest


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_14_repair_phase6_coupon_schema.sql"
)


class CouponRepairMigrationStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = re.sub(
            r"--[^\n]*",
            "",
            MIGRATION_PATH.read_text(encoding="utf-8"),
        ).strip()

    def test_repair_and_verification_run_in_one_transaction(self):
        self.assertTrue(self.sql.startswith("BEGIN;"))
        self.assertTrue(self.sql.endswith("COMMIT;"))
        self.assertLess(self.sql.index("$repair$;"), self.sql.index("$verify$"))


if __name__ == "__main__":
    unittest.main()
