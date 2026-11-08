"""Calls the real Gemini API. Skipped unless RUN_LIVE_GEMINI=1.

    RUN_LIVE_GEMINI=1 uv run pytest tests/test_live_gemini.py -v

Uses GEMINI_API_KEY and GEMINI_MODEL from .env and spends two requests.
"""

import os

import pytest

from ai_service.main import get_draft_use_case

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_LIVE_GEMINI") != "1", reason="set RUN_LIVE_GEMINI=1 to call Gemini"
)


def test_answers_a_question_the_knowledge_base_covers():
    res = get_draft_use_case().generateDraft(
        "I bought headphones 10 days ago and they still work, I just don't like them. Can I return them and is there a fee?",
        "Return",
    )

    assert res.result == "success", res.message
    assert res.data
    assert "12" in res.data  # the $12.00 fee for change-of-mind returns


def test_lists_what_the_knowledge_base_does_not_cover():
    res = get_draft_use_case().generateDraft(
        "Do you ship to Canada, and how long does it take?",
        "International shipping",
    )

    assert res.result == "success", res.message
    assert res.data
    assert res.missing_information, "expected Canada shipping to be listed as missing"
