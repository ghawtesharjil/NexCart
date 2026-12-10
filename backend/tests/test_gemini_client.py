import os
import unittest
from unittest.mock import patch

from app.core.gemini_client import (
    GeminiConfigurationError,
    get_gemini_client,
    get_gemini_model,
)


class GeminiClientConfigurationTests(unittest.TestCase):
    def tearDown(self):
        get_gemini_client.cache_clear()

    def test_model_uses_default_or_environment_override(self):
        with patch.dict(os.environ, {"GEMINI_MODEL": ""}):
            self.assertEqual(get_gemini_model(), "gemini-4-hydrogen")

        with patch.dict(os.environ, {"GEMINI_MODEL": " gemini-custom "}):
            self.assertEqual(get_gemini_model(), "gemini-custom")

    def test_missing_api_key_fails_with_safe_configuration_error(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            with self.assertRaisesRegex(
                GeminiConfigurationError,
                "GEMINI_API_KEY is not configured",
            ):
                get_gemini_client()

    def test_client_is_created_lazily_from_environment_key(self):
        sentinel_client = object()
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "app.core.gemini_client.genai.Client",
                return_value=sentinel_client,
            ) as client_factory,
        ):
            self.assertIs(get_gemini_client(), sentinel_client)
            self.assertIs(get_gemini_client(), sentinel_client)

        client_factory.assert_called_once_with(api_key="test-key")

    def test_client_initialization_errors_are_sanitized(self):
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}),
            patch(
                "app.core.gemini_client.genai.Client",
                side_effect=ValueError("test-key"),
            ),
        ):
            with self.assertRaisesRegex(
                GeminiConfigurationError,
                "Gemini client initialization failed",
            ) as error:
                get_gemini_client()

        self.assertNotIn("test-key", str(error.exception))


if __name__ == "__main__":
    unittest.main()
