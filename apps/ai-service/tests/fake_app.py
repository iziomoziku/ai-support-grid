"""The real service with Gemini replaced by a fixed answer.

Used by the Node integration tests (apps/api/test/ai-service.test.ts), so they
need no key and spend no quota:

    uv run fastapi run tests/fake_app.py
"""

from ai_service.main import app, get_draft_use_case
from fakes import fake_use_case, interaction, model_json

FAKE_DRAFT = "this is a test"
FAKE_MISSING_INFORMATION = ["international shipping"]

use_case, _ = fake_use_case(interaction(model_json(FAKE_DRAFT, FAKE_MISSING_INFORMATION)))
app.dependency_overrides[get_draft_use_case] = lambda: use_case
