"""Calls the real Gemini API and the real knowledge base. Skipped unless RUN_LIVE_GEMINI=1.

    RUN_LIVE_GEMINI=1 uv run pytest tests/test_live_gemini.py -v

Uses GEMINI_API_KEY, GEMINI_MODEL, GEMINI_EMBEDDING_MODEL and DATABASE_URL from .env,
needs the knowledge base ingested (uv run python src/ingest.py), and spends
3 embedding + 3 generation requests.
"""

import os

import pytest

from config import CONFIG, create_gemini_client, gemini_timeout_ms, require_env
from db import PostgresDB, create_postgress_pool
from embeddings import GeminiEmbedder
from generate_draft_use_case import GenerateDraftUseCase
from retriever import Retriever

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_LIVE_GEMINI") != "1", reason="set RUN_LIVE_GEMINI=1 to call Gemini"
)


@pytest.fixture(scope="module")
def use_case():
    # Same wiring as main.lifespan
    with create_postgress_pool(CONFIG.CONN) as pool:
        client = create_gemini_client(require_env("GEMINI_API_KEY"), gemini_timeout_ms())
        retriever = Retriever(GeminiEmbedder(client, CONFIG.MODEL), PostgresDB(pool))
        yield GenerateDraftUseCase(client, require_env("GEMINI_MODEL"), retriever)


def test_answers_a_question_the_knowledge_base_covers_and_cites_it(use_case):
    res = use_case.generateDraft(
        "I bought headphones 10 days ago and they still work, I just don't like them. Can I return them and is there a fee?",
        "Return",
    )

    assert res.result == "success", res.message
    assert res.data
    assert "12" in res.data  # the $12.00 fee for change-of-mind returns
    assert res.sources, "expected the draft to cite the refund policy"
    assert all(s.startswith("refund-policy#") for s in res.sources)


def test_lists_what_the_knowledge_base_does_not_cover(use_case):
    res = use_case.generateDraft(
        "Do you ship to Canada, and how long does it take?",
        "International shipping",
    )

    assert res.result == "success", res.message
    assert res.data
    assert res.missing_information, "expected Canada shipping to be listed as missing"


def test_does_not_invent_an_answer_when_nothing_relevant_is_retrieved(use_case):
    res = use_case.generateDraft("What's your CEO's name?", "Question")

    assert res.result == "success", res.message
    assert res.missing_information, "expected the off-topic question to be listed as missing"
    assert res.sources == []
