import os
from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel

load_dotenv()

class Config(BaseModel, arbitrary_types_allowed=True):
    DEFAULT_GEMINI_TIMEOUT_MS: str
    MODEL: str
    CONN: str
    # GEMINI_CLIENT: genai.Client
    THRESHOLD: float




def require_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"missing environment variable {name}")
    return value

def create_gemini_client(api_key: str, timeout_ms: int) -> genai.Client:
    return genai.Client(
        api_key=api_key,
        http_options={
            "timeout": timeout_ms,
            "retry_options": {"attempts": 2, "http_status_codes": [408, 429]},
        },
    )

def gemini_timeout_ms() -> int:
    raw = os.environ.get("GEMINI_TIMEOUT_MS", "25000").strip()
    if not raw.isdigit() or int(raw) <= 0:
        raise RuntimeError("GEMINI_TIMEOUT_MS must be a positive integer")
    return int(raw)

CONFIG: Config = Config(
    DEFAULT_GEMINI_TIMEOUT_MS="25000",
    MODEL=require_env("GEMINI_EMBEDDING_MODEL"),
    CONN = require_env("DATABASE_URL"),
    THRESHOLD = 0.40
)

