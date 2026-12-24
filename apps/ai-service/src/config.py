import os
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel
import re


load_dotenv()

class Config(BaseModel, arbitrary_types_allowed=True):
    DEFAULT_GEMINI_TIMEOUT_MS: str
    MODEL: str
    CONN: str
    THRESHOLD: float


EMAIL_TAG = re.compile(r"</?\s*customer_email\s*>", re.IGNORECASE)

def build_prompt(subject: str, message: str) -> str:
    subject = EMAIL_TAG.sub("", subject)
    message = EMAIL_TAG.sub("", message)
    return f"<customer_email>\nSubject: {subject}\n\n{message}\n</customer_email>"

def require_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"missing environment variable {name}")
    return value

NO_STATUS_CODE = 599
DRAFT_RETRY_OPTIONS = types.HttpRetryOptionsDict(attempts=1, http_status_codes=[NO_STATUS_CODE])
INGEST_RETRY_OPTIONS = types.HttpRetryOptionsDict(attempts=2, http_status_codes=[408, 429])

def create_gemini_client(
    api_key: str,
    timeout_ms: int,
    retry_options: types.HttpRetryOptionsDict = DRAFT_RETRY_OPTIONS,
    base_url: str | None = None,
) -> genai.Client:
    http_options = types.HttpOptionsDict(
        timeout=timeout_ms, retry_options=retry_options, base_url=base_url
    )
    return genai.Client(api_key=api_key, http_options=http_options)

def gemini_timeout_ms() -> int:
    raw = os.environ.get("GEMINI_TIMEOUT_MS", "15000").strip()
    if not raw.isdigit() or int(raw) <= 0:
        raise RuntimeError("GEMINI_TIMEOUT_MS must be a positive integer")
    return int(raw)

CONFIG: Config = Config(
    DEFAULT_GEMINI_TIMEOUT_MS="15000",
    MODEL=require_env("GEMINI_EMBEDDING_MODEL"),
    CONN = require_env("DATABASE_URL"),
    THRESHOLD = 0.40
)

