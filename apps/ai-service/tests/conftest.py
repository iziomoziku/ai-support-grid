"""Loaded by pytest before any test module, so it runs before `config` is imported.

`config.py` reads required env vars at import time. Load the real .env first (so
integration tests see the real DATABASE_URL), then fill in harmless defaults for
anything still missing, so unit tests import cleanly on a machine without a .env.
"""

import os

from dotenv import load_dotenv

load_dotenv()

os.environ.setdefault("GEMINI_EMBEDDING_MODEL", "test-embedding-model")
os.environ.setdefault("DATABASE_URL", "postgresql://unused@127.0.0.1:1/unused")
