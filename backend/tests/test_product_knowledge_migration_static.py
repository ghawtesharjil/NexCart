from pathlib import Path
import unittest


MIGRATION_DIR = Path(__file__).resolve().parents[1] / "migrations"
UP_MIGRATION = (
    MIGRATION_DIR / "2026_12_14_add_product_knowledge.sql"
).read_text(encoding="utf-8").lower()
DOWN_MIGRATION = (
    MIGRATION_DIR / "rollback_2026_12_14_add_product_knowledge.sql"
).read_text(encoding="utf-8").lower()
FTS_UP_MIGRATION = (
    MIGRATION_DIR / "2026_12_17_add_product_knowledge_fts_index.sql"
).read_text(encoding="utf-8").lower()
FTS_DOWN_MIGRATION = (
    MIGRATION_DIR / "rollback_2026_12_17_add_product_knowledge_fts_index.sql"
).read_text(encoding="utf-8").lower()


class ProductKnowledgeMigrationTests(unittest.TestCase):
    def test_up_migration_creates_extension_and_knowledge_contract(self):
        self.assertIn("create extension if not exists vector", UP_MIGRATION)
        self.assertIn("public.vector(384)", UP_MIGRATION)
        self.assertIn("create table public.product_knowledge", UP_MIGRATION)
        self.assertIn("product_id integer null", UP_MIGRATION)
        self.assertIn("doc_type varchar(16) not null", UP_MIGRATION)
        self.assertIn("check (doc_type in ('product', 'policy'))", UP_MIGRATION)
        self.assertIn("in_stock boolean not null default true", UP_MIGRATION)
        self.assertIn("references public.products(id)", UP_MIGRATION)

    def test_rollback_drops_only_the_knowledge_table(self):
        self.assertIn("drop table public.product_knowledge", DOWN_MIGRATION)
        self.assertNotIn("drop extension", DOWN_MIGRATION)

    def test_fts_index_migration_adds_and_removes_gin_index(self):
        self.assertIn("using gin", FTS_UP_MIGRATION)
        self.assertIn("to_tsvector", FTS_UP_MIGRATION)
        self.assertIn("ix_product_knowledge_fts", FTS_UP_MIGRATION)
        self.assertIn("drop index if exists public.ix_product_knowledge_fts", FTS_DOWN_MIGRATION)


if __name__ == "__main__":
    unittest.main()
