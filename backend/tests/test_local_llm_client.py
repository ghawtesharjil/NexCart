import json
import os
import unittest
from unittest.mock import patch

import httpx

from app.core.local_llm_client import (
    LocalLLMConfigurationError,
    LocalLLMProviderError,
    check_local_llm_health,
    generate_local_reply,
    get_local_llm_settings,
)

_ASYNC_CLIENT = httpx.AsyncClient


class LocalLLMClientTests(unittest.IsolatedAsyncioTestCase):
    async def call_provider(self, handler, environment=None):
        client = _ASYNC_CLIENT(transport=httpx.MockTransport(handler))
        configured_environment = {
            "LOCAL_LLM_BASE_URL": "http://127.0.0.1:9931/v1",
            "LOCAL_LLM_MODEL": "qwen-test",
            **(environment or {}),
        }
        try:
            with (
                patch.dict(os.environ, configured_environment, clear=False),
                patch(
                    "app.core.local_llm_client.httpx.AsyncClient",
                    return_value=client,
                ),
            ):
                return await generate_local_reply(
                    [{"role": "user", "content": "Hello"}],
                    "Use retrieved facts only.",
                    knowledge_context=[{"source_id": "S1", "title": "Shipping", "content": "₹49"}],
                    product_context=[{"name": "Test product"}],
                    business_context={"return_window_days": 7},
                )
        finally:
            await client.aclose()

    async def test_success_uses_final_content_and_disables_thinking(self):
        observed = {}

        def handler(request):
            observed["payload"] = json.loads(request.content)
            observed["authorization"] = request.headers.get("authorization")
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": "A verified local answer.",
                                "reasoning_content": "Never expose this.",
                            }
                        }
                    ]
                },
            )

        reply = await self.call_provider(
            handler,
            {"LOCAL_LLM_API_KEY": "test-only-local-key"},
        )

        self.assertEqual(reply, "A verified local answer.")
        self.assertEqual(observed["payload"]["model"], "qwen-test")
        self.assertEqual(
            observed["payload"]["chat_template_kwargs"],
            {"enable_thinking": False},
        )
        self.assertEqual(
            observed["authorization"],
            "Bearer test-only-local-key",
        )
        self.assertIn("Server-retrieved knowledge_sources JSON", observed["payload"]["messages"][0]["content"])
        self.assertIn("Server-retrieved catalog_products JSON", observed["payload"]["messages"][0]["content"])
        self.assertIn("Server-retrieved business_context JSON", observed["payload"]["messages"][0]["content"])

    async def test_reasoning_only_response_is_rejected(self):
        def handler(_request):
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": " ",
                                "reasoning_content": "private reasoning",
                            }
                        }
                    ]
                },
            )

        with self.assertRaises(LocalLLMProviderError) as error:
            await self.call_provider(handler)

        self.assertEqual(error.exception.category, "empty_response")
        self.assertNotIn("private reasoning", str(error.exception))

    async def test_thinking_tags_are_removed_from_visible_content(self):
        def handler(_request):
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": "<think>private</think>Final answer.",
                            }
                        }
                    ]
                },
            )

        self.assertEqual(
            await self.call_provider(handler),
            "Final answer.",
        )

    async def test_unavailable_model_and_timeout_are_classified_safely(self):
        def unavailable(request):
            raise httpx.ConnectError("offline", request=request)

        with self.assertRaises(LocalLLMProviderError) as unavailable_error:
            await self.call_provider(unavailable)
        self.assertEqual(unavailable_error.exception.category, "unavailable")

        def timeout(request):
            raise httpx.ReadTimeout("slow", request=request)

        with self.assertRaises(LocalLLMProviderError) as timeout_error:
            await self.call_provider(timeout)
        self.assertEqual(timeout_error.exception.category, "timeout")

    async def test_invalid_provider_response_is_rejected(self):
        def handler(_request):
            return httpx.Response(200, json={"choices": []})

        with self.assertRaises(LocalLLMProviderError) as error:
            await self.call_provider(handler)
        self.assertEqual(error.exception.category, "invalid_response")

    async def test_health_check_validates_configured_model_alias(self):
        client = _ASYNC_CLIENT(
            transport=httpx.MockTransport(
                lambda _request: httpx.Response(
                    200,
                    json={"data": [{"id": "qwen-test"}]},
                )
            )
        )
        try:
            with (
                patch.dict(
                    os.environ,
                    {
                        "LOCAL_LLM_BASE_URL": "http://127.0.0.1:9931/v1",
                        "LOCAL_LLM_MODEL": "qwen-test",
                    },
                    clear=False,
                ),
                patch(
                    "app.core.local_llm_client.httpx.AsyncClient",
                    return_value=client,
                ),
            ):
                self.assertTrue(await check_local_llm_health())
        finally:
            await client.aclose()

    def test_remote_provider_url_is_rejected(self):
        with patch.dict(
            os.environ,
            {"LOCAL_LLM_BASE_URL": "http://example.com/v1"},
            clear=False,
        ):
            with self.assertRaises(LocalLLMConfigurationError):
                get_local_llm_settings()
