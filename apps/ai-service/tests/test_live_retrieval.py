"""Retrieval relevance against the real knowledge base. Skipped unless RUN_LIVE_GEMINI=1.

    RUN_LIVE_GEMINI=1 uv run pytest tests/test_live_retrieval.py -v

The questions match src/scripts/tune_threshold.py, which is how CONFIG.THRESHOLD was chosen.
Needs the knowledge base ingested and spends 8 embedding requests.
"""

import os

import pytest

from config import CONFIG, create_gemini_client, gemini_timeout_ms, require_env
from db import PostgresDB, create_postgress_pool
from embeddings import GeminiEmbedder
from retriever import Retriever

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_LIVE_GEMINI") != "1", reason="set RUN_LIVE_GEMINI=1 to call Gemini"
)

ON_TOPIC = [
    ("Can I return my headphones after 40 days?", "refund-policy"),
    ("How much does standard shipping cost?", "shipping-policy"),
    ("My cable stopped working after 8 months?", "warranty-policy"),
    ("How do I cancel my subscription?", "billing-policy"),
    ("Why is there a pending charge on my card?", "billing-policy"),
    ("Can I change my delivery address?", "shipping-policy"),
]


@pytest.fixture(scope="module")
def retriever():
    with create_postgress_pool(CONFIG.CONN) as pool:
        client = create_gemini_client(require_env("GEMINI_API_KEY"), gemini_timeout_ms())
        yield Retriever(GeminiEmbedder(client, CONFIG.MODEL), PostgresDB(pool))


@pytest.mark.parametrize("question, expected_document", ON_TOPIC)
def test_returns_the_right_policy_first_for_a_known_question(retriever, question, expected_document):
    chunks = retriever.retrieve("", question, "default")

    assert chunks, f"nothing under the threshold for {question!r}"
    assert chunks[0].document_id == expected_document
    assert all(c.distance <= CONFIG.THRESHOLD for c in chunks)


def test_returns_nothing_for_an_off_topic_question(retriever):
    assert retriever.retrieve("", "What's your CEO's name?", "default") == []


def test_near_miss_still_retrieves_the_closest_topic(retriever):
    # Known limit of a distance threshold: "ship to Mars" looks like shipping. The prompt's
    # grounding rule, not retrieval, is what stops the model inventing an answer here.
    chunks = retriever.retrieve("", "Do you ship to Mars?", "default")

    assert chunks and chunks[0].document_id == "shipping-policy"


def test_only_returns_the_requested_tenant(retriever):
    assert retriever.retrieve("", "Can I return my headphones after 40 days?", "no-such-tenant") == []
