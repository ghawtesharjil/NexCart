import unittest

from app.core.chat_service import contains_sensitive_credentials


class ChatServiceTests(unittest.TestCase):
    def test_detects_credential_values_without_matching_normal_questions(self):
        self.assertTrue(
            contains_sensitive_credentials("APP_API_KEY=not-a-real-key")
        )
        self.assertTrue(
            contains_sensitive_credentials(
                "Authorization: Bearer eyJabcdefghijk.abcdefghijk.abcdefghijk"
            )
        )
        self.assertTrue(
            contains_sensitive_credentials("card number: 4111 1111 1111 1111")
        )
        self.assertFalse(
            contains_sensitive_credentials("How do I reset my password?")
        )
