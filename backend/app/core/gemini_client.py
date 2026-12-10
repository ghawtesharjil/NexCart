import os
from functools import lru_cache

from dotenv import load_dotenv
from google import genai


load_dotenv()

DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen"


class GeminiConfigurationError(RuntimeError):
    pass


def get_gemini_model() -> str:
    return os.getenv("GEMINI_MODEL", "").strip() or DEFAULT_GEMINI_MODEL


@lru_cache(maxsize=1)
def get_gemini_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise GeminiConfigurationError("GEMINI_API_KEY is not configured.")

    try:
        return genai.Client(api_key=api_key)
    except Exception:
        raise GeminiConfigurationError(
            "Gemini client initialization failed."
        ) from None
