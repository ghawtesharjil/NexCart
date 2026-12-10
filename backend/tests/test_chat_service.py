import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from app.core.chat_service import (
    SYSTEM_INSTRUCTION,
    ChatServiceError,
    contains_sensitive_credentials,
    generate_reply,
)
from app.core.gemini_client import GeminiConfigurationError


class ProviderRateLimitError(Exception):
    code = 429


class ProviderUnavailableError(Exception):
    code = 503


class ChatServiceTests(unittest.TestCase):
    def test_detects_credential_values_without_matching_normal_questions(self):
        self.assertTrue(
            contains_sensitive_credentials("GEMINI_API_KEY=not-a-real-key")
        )
        self.assertTrue(
            contains_sensitive_credentials(
                "Authorization: Bearer eyJabcdefghijk.abcdefghijk.abcdefghijk"
            )
        )
        self.assertFalse(
            contains_sensitive_credentials("How do I reset my password?")
        )

    def test_generates_reply_with_system_instruction_and_serialized_history(self):
        interaction = SimpleNamespace(output_text="  Helpful answer.  ")
        create_interaction = Mock(return_value=interaction)
        client = SimpleNamespace(
            interactions=SimpleNamespace(create=create_interaction),
        )

        with (
            patch("app.core.chat_service.get_gemini_client", return_value=client),
            patch(
                "app.core.chat_service.get_gemini_model",
                return_value="gemini-test",
            ),
        ):
            reply = generate_reply(
                [
                    {"role": "user", "content": "Hello"},
                    {"role": "assistant", "content": "Hi"},
                    {"role": "user", "content": "What can you help with?"},
                ]
            )

        self.assertEqual(reply, "Helpful answer.")
        call = create_interaction.call_args
        self.assertEqual(call.kwargs["api_version"], "v1")
        self.assertEqual(call.kwargs["model"], "gemini-test")
        self.assertEqual(
            json.loads(call.kwargs["input"]),
            {
                "messages": [
                    {"role": "user", "content": "Hello"},
                    {"role": "assistant", "content": "Hi"},
                    {"role": "user", "content": "What can you help with?"},
                ]
            },
        )
        self.assertEqual(
            call.kwargs["system_instruction"],
            SYSTEM_INSTRUCTION,
        )
        self.assertEqual(
            call.kwargs["generation_config"],
            {"thinking_level": "low"},
        )
        self.assertFalse(call.kwargs["store"])
        self.assertEqual(create_interaction.call_count, 1)

    def test_missing_api_key_is_reported_as_safe_service_unavailable(self):
        with patch(
            "app.core.chat_service.get_gemini_client",
            side_effect=GeminiConfigurationError(
                "GEMINI_API_KEY is not configured."
            ),
        ):
            with self.assertRaises(ChatServiceError) as error:
                generate_reply([{"role": "user", "content": "Hello"}])

        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(
            error.exception.detail,
            "The chat service is not configured.",
        )

    def test_sensitive_history_is_rejected_before_provider_call(self):
        with patch("app.core.chat_service.get_gemini_client") as get_client:
            with self.assertRaises(ChatServiceError) as error:
                generate_reply(
                    [{"role": "user", "content": "password=not-a-real-value"}]
                )

        self.assertEqual(error.exception.status_code, 400)
        get_client.assert_not_called()

    def test_provider_errors_are_sanitized_and_rate_limits_are_mapped(self):
        client = SimpleNamespace(
            interactions=SimpleNamespace(
                create=Mock(side_effect=ProviderRateLimitError()),
            ),
        )
        with (
            patch("app.core.chat_service.get_gemini_client", return_value=client),
            patch(
                "app.core.chat_service.get_gemini_model",
                return_value="gemini-test",
            ),
        ):
            with self.assertRaises(ChatServiceError) as error:
                generate_reply([{"role": "user", "content": "Hello"}])

        self.assertEqual(error.exception.status_code, 503)
        self.assertNotIn("429", error.exception.detail)

    def test_provider_unavailable_error_remains_a_sanitized_503(self):
        client = SimpleNamespace(
            interactions=SimpleNamespace(
                create=Mock(side_effect=ProviderUnavailableError()),
            ),
        )
        with (
            patch("app.core.chat_service.get_gemini_client", return_value=client),
            patch(
                "app.core.chat_service.get_gemini_model",
                return_value="gemini-test",
            ),
        ):
            with self.assertRaises(ChatServiceError) as error:
                generate_reply([{"role": "user", "content": "Hello"}])

        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(
            error.exception.detail,
            "The chat service is temporarily unavailable.",
        )

    def test_empty_provider_response_fails_explicitly(self):
        client = SimpleNamespace(
            interactions=SimpleNamespace(
                create=Mock(
                    return_value=SimpleNamespace(output_text=None),
                ),
            ),
        )
        with (
            patch("app.core.chat_service.get_gemini_client", return_value=client),
            patch(
                "app.core.chat_service.get_gemini_model",
                return_value="gemini-test",
            ),
        ):
            with self.assertRaises(ChatServiceError) as error:
                generate_reply([{"role": "user", "content": "Hello"}])

        self.assertEqual(error.exception.status_code, 502)


if __name__ == "__main__":
    unittest.main()
