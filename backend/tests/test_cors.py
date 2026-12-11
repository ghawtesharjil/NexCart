import asyncio
import os
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from starlette.responses import JSONResponse

from app.core.cors import configure_cors, get_allowed_origins


class CorsConfigurationTests(unittest.TestCase):
    def test_local_origins_are_allowed_by_default(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(
                get_allowed_origins(),
                ["http://localhost:3000"],
            )

    def test_origins_can_be_configured_and_deduplicated(self):
        with patch.dict(
            os.environ,
            {"CORS_ALLOWED_ORIGINS": "https://shop.example, https://admin.example,https://shop.example"},
            clear=True,
        ):
            self.assertEqual(
                get_allowed_origins(),
                ["https://shop.example", "https://admin.example"],
            )

    def test_wildcards_and_non_origin_urls_are_rejected(self):
        for value in ("*", "https://shop.example/path", ""):
            with self.subTest(value=value), patch.dict(
                os.environ,
                {"CORS_ALLOWED_ORIGINS": value},
                clear=True,
            ):
                with self.assertRaises(ValueError):
                    get_allowed_origins()

    def test_cors_preflight_and_actual_error_response(self):
        fastapi_app = FastAPI()

        @fastapi_app.get("/wishlists/")
        async def list_wishlists():
            return JSONResponse(
                status_code=401,
                content={"detail": "Authentication required"},
                headers={"Retry-After": "60"},
            )

        @fastapi_app.get("/broken")
        async def broken_endpoint():
            raise RuntimeError("Internal test failure")

        app = configure_cors(fastapi_app)

        async def request(scope):
            messages = []

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(message):
                messages.append(message)

            try:
                await app(scope, receive, send)
            except RuntimeError as error:
                if str(error) != "Internal test failure":
                    raise
            return messages

        def http_scope(method, path, headers):
            raw_path = path.encode("ascii")
            return {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": method,
                "scheme": "http",
                "path": path,
                "raw_path": raw_path,
                "query_string": b"",
                "headers": headers,
                "client": ("127.0.0.1", 12345),
                "server": ("testserver", 80),
            }

        for method in ("GET", "POST", "PUT", "PATCH", "DELETE"):
            with self.subTest(method=method):
                preflight_messages = asyncio.run(
                    request(
                        http_scope(
                            "OPTIONS",
                            "/wishlists/",
                            [
                                (b"origin", b"http://localhost:3000"),
                                (
                                    b"access-control-request-method",
                                    method.encode("ascii"),
                                ),
                                (
                                    b"access-control-request-headers",
                                    b"authorization,content-type",
                                ),
                            ],
                        )
                    )
                )
                preflight_start = next(
                    message
                    for message in preflight_messages
                    if message["type"] == "http.response.start"
                )
                preflight_headers = dict(preflight_start["headers"])
                self.assertEqual(preflight_start["status"], 200)
                self.assertEqual(
                    preflight_headers[b"access-control-allow-origin"],
                    b"http://localhost:3000",
                )
                self.assertIn(
                    method.encode("ascii"),
                    preflight_headers[b"access-control-allow-methods"],
                )
                self.assertIn(
                    b"authorization",
                    preflight_headers[b"access-control-allow-headers"].lower(),
                )
                self.assertIn(
                    b"content-type",
                    preflight_headers[b"access-control-allow-headers"].lower(),
                )
                self.assertNotIn(
                    b"access-control-allow-credentials",
                    preflight_headers,
                )

        error_messages = asyncio.run(
            request(
                http_scope(
                    "GET",
                    "/wishlists/",
                    [(b"origin", b"http://localhost:3000")],
                )
            )
        )
        error_start = next(
            message
            for message in error_messages
            if message["type"] == "http.response.start"
        )
        self.assertEqual(error_start["status"], 401)
        self.assertIn(
            (b"access-control-allow-origin", b"http://localhost:3000"),
            error_start["headers"],
        )
        self.assertIn(
            (b"access-control-expose-headers", b"Retry-After"),
            error_start["headers"],
        )

        denied_messages = asyncio.run(
            request(
                http_scope(
                    "GET",
                    "/wishlists/",
                    [(b"origin", b"https://untrusted.example")],
                )
            )
        )
        denied_start = next(
            message
            for message in denied_messages
            if message["type"] == "http.response.start"
        )
        self.assertNotIn(
            b"access-control-allow-origin",
            dict(denied_start["headers"]),
        )

        server_error_messages = asyncio.run(
            request(
                http_scope(
                    "GET",
                    "/broken",
                    [(b"origin", b"http://localhost:3000")],
                )
            )
        )
        server_error_start = next(
            message
            for message in server_error_messages
            if message["type"] == "http.response.start"
        )
        self.assertEqual(server_error_start["status"], 500)
        self.assertIn(
            (b"access-control-allow-origin", b"http://localhost:3000"),
            server_error_start["headers"],
        )
