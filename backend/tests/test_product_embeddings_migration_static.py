from pathlib import Path
import unittest


MIGRATION_DIR = Path(__file__).resolve().parents[1] / "migrations"
UP_MIGRATION = (
    MIGRATION_DIR / "2026_12_11_add_product_embeddings.sql"
).read_text(encoding="utf-8").lower()
DOWN_MIGRATION = (
    MIGRATION_DIR / "rollback_2026_12_11_add_product_embeddings.sql"
).read_text(encoding="utf-8").lower()


class ProductEmbeddingMigrationTests(unittest.TestCase):
    def test_up_migration_is_targeted_and_defines_the_embedding_contract(self):
        self.assertIn("begin;", UP_MIGRATION)
        self.assertIn("current_database()", UP_MIGRATION)
        self.assertIn("marketnest_reconciliation_test", UP_MIGRATION)
        self.assertIn("public.vector(384)", UP_MIGRATION)
        self.assertIn("references public.products(id)", UP_MIGRATION)
        self.assertIn("on delete cascade", UP_MIGRATION)
        self.assertIn("pk_product_embeddings", UP_MIGRATION)
        self.assertIn("primary key (product_id, model_id)", UP_MIGRATION)
        self.assertIn("content_fingerprint varchar(64)", UP_MIGRATION)
        self.assertNotIn("marketnest_db", UP_MIGRATION)
        self.assertNotIn("create extension", UP_MIGRATION)

    def test_rollback_only_drops_generated_embeddings_and_preserves_extension(self):
        self.assertIn("current_database()", DOWN_MIGRATION)
        self.assertIn("marketnest_reconciliation_test", DOWN_MIGRATION)
        self.assertIn("drop table public.product_embeddings", DOWN_MIGRATION)
        self.assertNotIn("drop extension", DOWN_MIGRATION)
        self.assertNotIn("marketnest_db", DOWN_MIGRATION)


if __name__ == "__main__":
    unittest.main()
