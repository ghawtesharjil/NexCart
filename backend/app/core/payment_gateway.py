
import os

import razorpay
from dotenv import load_dotenv
from fastapi import HTTPException, status


load_dotenv()

TEST_MODE_ERROR = "Razorpay TEST MODE is not configured"
LIVE_MODE_ERROR = "Razorpay LIVE MODE is not configured"

def _get_test_mode_credentials() -> tuple[str, str]:
    key_id = os.getenv("RAZORPAY_KEY_ID")
    key_secret = os.getenv("RAZORPAY_KEY_SECRET")

    if (
        not key_id
        or not key_id.startswith("rzp_test_")
        or not key_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=TEST_MODE_ERROR
        )

    return key_id, key_secret


def _get_razorpay_credentials() -> tuple[str, str]:
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    if app_env == "production":
        key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
        key_secret = os.getenv("RAZORPAY_KEY_SECRET", "")
        if (
            not key_id
            or not key_id.startswith("rzp_live_")
            or not key_secret
        ):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=LIVE_MODE_ERROR,
            )
        return key_id, key_secret
    return _get_test_mode_credentials()


def get_razorpay_client():
    key_id, key_secret = _get_razorpay_credentials()

    try:
        client = razorpay.Client(
            auth=(key_id, key_secret)
        )
        return client

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to initialize Razorpay client"
        )


def get_razorpay_key_id():
    key_id, _ = _get_razorpay_credentials()
    return key_id


def get_razorpay_webhook_secret() -> str:
    secret = os.getenv("RAZORPAY_WEBHOOK_SECRET", "").strip()
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Razorpay webhook secret is not configured",
        )
    return secret
