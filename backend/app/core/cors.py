import ipaddress
import logging
import os
from urllib.parse import urlsplit

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


_DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:3000",
)
_ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
_ALLOWED_HEADERS = ["Authorization", "Content-Type", "Accept", "X-CSRF-Token"]
_EXPOSED_HEADERS = ["Retry-After"]
_LOCAL_ENVIRONMENTS = {"dev", "development", "local", "test"}
logger = logging.getLogger(__name__)


def _is_local_host(hostname: str) -> bool:
    normalized_hostname = hostname.lower().rstrip(".")
    if normalized_hostname == "localhost" or normalized_hostname.endswith(
        ".localhost"
    ):
        return True

    try:
        address = ipaddress.ip_address(normalized_hostname)
    except ValueError:
        return False
    return address.is_loopback or address.is_unspecified


def get_allowed_origins(*, allow_credentials: bool = False) -> list[str]:
    configured_environment = os.getenv("APP_ENV")
    if configured_environment is None:
        logger.warning(
            "APP_ENV is unset; assuming local development. Set APP_ENV and "
            "CORS_ALLOWED_ORIGINS explicitly before deployment."
        )
    environment = (
        configured_environment.strip().lower()
        if configured_environment is not None
        else "development"
    )
    is_local_environment = environment in _LOCAL_ENVIRONMENTS
    configured_origins = os.getenv("CORS_ALLOWED_ORIGINS")
    if configured_origins is None:
        if is_local_environment:
            return list(_DEFAULT_ALLOWED_ORIGINS)
        raise ValueError(
            "CORS_ALLOWED_ORIGINS is required outside local development."
        )

    origins = [origin.strip() for origin in configured_origins.split(",")]
    if not origins or any(not origin for origin in origins):
        raise ValueError("CORS_ALLOWED_ORIGINS must contain comma-separated origins.")

    for origin in origins:
        parsed_origin = urlsplit(origin)
        if origin == "*" and allow_credentials:
            raise ValueError(
                "Wildcard CORS origins cannot be used when credentials are enabled."
            )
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
        if (
            configured_environment is None
            and not _is_local_host(parsed_origin.hostname or "")
        ):
            raise ValueError(
                "APP_ENV must be set explicitly when allowing non-local origins."
            )
        try:
            parsed_origin.port
        except ValueError as error:
            raise ValueError(
                f"Invalid port in CORS_ALLOWED_ORIGINS entry: {origin}"
            ) from error

        if not is_local_environment:
            if parsed_origin.scheme != "https":
                raise ValueError(
                    "CORS_ALLOWED_ORIGINS must use HTTPS outside local development."
                )
            if _is_local_host(parsed_origin.hostname or ""):
                raise ValueError(
                    "CORS_ALLOWED_ORIGINS cannot contain localhost origins "
                    "outside local development."
                )

    return list(dict.fromkeys(origins))


def configure_cors(
    app: FastAPI,
    *,
    allow_credentials: bool = False,
) -> CORSMiddleware:
    return CORSMiddleware(
        app,
        allow_origins=get_allowed_origins(
            allow_credentials=allow_credentials,
        ),
        allow_credentials=allow_credentials,
        allow_methods=_ALLOWED_METHODS,
        allow_headers=_ALLOWED_HEADERS,
        expose_headers=_EXPOSED_HEADERS,
    )
