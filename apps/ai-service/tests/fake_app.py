"""The real service with Gemini, Postgres and retrieval replaced by fixed answers.

Used by the Node integration tests (apps/api/test/ai-service.test.ts), so they
need no key, no knowledge base and spend no quota:

    uv run fastapi run tests/fake_app.py
"""

import sys
from contextlib import asynccontextmanager
from pathlib import Path

# `fastapi run tests/fake_app.py` only puts tests/ on the import path; the service lives in src/.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from main import app, get_draft_use_case  # noqa: E402
from fakes import fake_use_case, interaction, model_json, retrieved_chunk

FAKE_DRAFT = "this is a test"
FAKE_MISSING_INFORMATION = ["international shipping"]
FAKE_SOURCES = ["refund-policy#0"]  # the label of the one fake chunk the fake retriever returns

use_case, _ = fake_use_case(
    interaction(model_json(FAKE_DRAFT, FAKE_MISSING_INFORMATION, FAKE_SOURCES)),
    chunks=[retrieved_chunk(document_id="refund-policy", chunk_index=0)],
)
app.dependency_overrides[get_draft_use_case] = lambda: use_case


# The real lifespan opens a Postgres pool and builds a Gemini client; this app needs neither.
@asynccontextmanager
async def no_startup(_app):
    yield


app.router.lifespan_context = no_startup
