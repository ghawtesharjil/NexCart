import unittest
from pathlib import Path


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_18_remove_chatbot_vector_features.sql"
)


class ChatbotRemovalMigrationTests(unittest.TestCase):
    def test_drops_chatbot_and_vector_tables_before_vector_extension(self):
        sql = MIGRATION_PATH.read_text(encoding="utf-8").lower()
        objects = (
            "public.chat_messages",
            "public.chat_rate_limits",
            "public.chat_sessions",
            "public.rag_chunks",
            "public.product_knowledge",
            "public.product_embeddings",
        )
        positions = [
            sql.index(f"drop table if exists {name}")
            for name in objects
        ]
        extension_position = sql.index("drop extension if exists vector")

        self.assertEqual(positions, sorted(positions))
        self.assertLess(positions[-1], extension_position)
        self.assertNotIn("drop extension if exists vector cascade", sql)


if __name__ == "__main__":
    unittest.main()
