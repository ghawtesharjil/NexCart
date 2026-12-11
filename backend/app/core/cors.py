import os
from urllib.parse import urlsplit

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


_DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:3000",
)
_ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
_ALLOWED_HEADERS = ["Authorization", "Content-Type", "Accept"]
_EXPOSED_HEADERS = ["Retry-After"]


def get_allowed_origins() -> list[str]:
    configured_origins = os.getenv("CORS_ALLOWED_ORIGINS")
    if configured_origins is None:
        return list(_DEFAULT_ALLOWED_ORIGINS)

    origins = [origin.strip() for origin in configured_origins.split(",")]
    if not origins or any(not origin for origin in origins):
        raise ValueError("CORS_ALLOWED_ORIGINS must contain comma-separated origins.")

    for origin in origins:
        parsed_origin = urlsplit(origin)
        if (
            origin == "*"
            or parsed_origin.scheme not in {"http", "https"}
            or not parsed_origin.hostname
            or "*" in parsed_origin.hostname
            or parsed_origin.path
            or parsed_origin.query
            or parsed_origin.fragment
            or parsed_origin.username
            or parsed_origin.password
        ):
            raise ValueError(
                "CORS_ALLOWED_ORIGINS must contain exact HTTP or HTTPS origins; "
                "wildcards and URL paths are not allowed."
            )
        try:
            parsed_origin.port
        except ValueError as error:
            raise ValueError(
                f"Invalid port in CORS_ALLOWED_ORIGINS entry: {origin}"
            ) from error

    return list(dict.fromkeys(origins))


def configure_cors(app: FastAPI) -> CORSMiddleware:
    return CORSMiddleware(
        app,
        allow_origins=get_allowed_origins(),
        allow_credentials=False,
        allow_methods=_ALLOWED_METHODS,
        allow_headers=_ALLOWED_HEADERS,
        expose_headers=_EXPOSED_HEADERS,
    )
