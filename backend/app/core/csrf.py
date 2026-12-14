import hashlib
import hmac
import os
import secrets

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.security import SECRET_KEY


CSRF_COOKIE_NAME = "sarvify_csrf"
CSRF_HEADER_NAME = "X-CSRF-Token"
_configured_csrf_secret = os.getenv("CSRF_SECRET_KEY", "").strip()
CSRF_SECRET_KEY = (
    _configured_csrf_secret.encode("utf-8")
    if _configured_csrf_secret
    else hmac.new(
        SECRET_KEY.encode("utf-8"),
        b"sarvify-csrf-signing-key-v1",
        hashlib.sha256,
    ).digest()
)
CSRF_EXEMPT_PATHS = {"/payments/webhooks/razorpay"}
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def create_csrf_token() -> str:
    nonce = secrets.token_urlsafe(32)
    signature = hmac.new(
        CSRF_SECRET_KEY,
        nonce.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{nonce}.{signature}"


def is_valid_csrf_token(cookie_value: str | None, header_value: str | None) -> bool:
    if not cookie_value or not header_value:
        return False
    if not hmac.compare_digest(cookie_value, header_value):
        return False

    try:
        nonce, provided_signature = cookie_value.rsplit(".", 1)
    except ValueError:
        return False

    expected_signature = hmac.new(
        CSRF_SECRET_KEY,
        nonce.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(provided_signature, expected_signature)


class CSRFMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        if (
            request.method in UNSAFE_METHODS
            and request.url.path not in CSRF_EXEMPT_PATHS
            and not is_valid_csrf_token(
                request.cookies.get(CSRF_COOKIE_NAME),
                request.headers.get(CSRF_HEADER_NAME),
            )
        ):
            return JSONResponse(
                status_code=403,
                content={"detail": "CSRF token missing or invalid"},
            )

        return await call_next(request)
