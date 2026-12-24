"""The real google-genai client against a local fake Gemini server.

Checks the retry settings in config.DRAFT_RETRY_OPTIONS do what its comment
says: each call to Gemini is one request, Retry-After is never waited out, and
a Gemini that never answers costs one timeout per call. No key or quota needed.
"""

import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from config import INGEST_RETRY_OPTIONS, create_gemini_client
from embeddings import GeminiEmbedder
from fakes import FakeDB, FakeRetriever
from generate_draft_use_case import GenerateDraftUseCase
from retriever import Retriever
from schema import ResultTypes

TIMEOUT_MS = 500


class FakeGemini:
    """Answers every request with `status`, or never answers when status is None."""

    def __init__(self):
        self.status: int | None = 503
        self.retry_after = "3600"
        self.requests: list[str] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                fake.requests.append(self.path)
                self.rfile.read(int(self.headers.get("content-length", 0)))
                if fake.status is None:
                    time.sleep(TIMEOUT_MS / 1000 * 4)
                    return
                body = b'{"error":{"code":%d,"message":"fake","status":"FAKE"}}' % fake.status
                self.send_response(fake.status)
                self.send_header("content-type", "application/json")
                self.send_header("retry-after", fake.retry_after)
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.server.block_on_close = False
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def gemini():
    fake = FakeGemini()
    yield fake
    fake.close()


def draft_client(gemini: FakeGemini):
    return create_gemini_client("test-key", TIMEOUT_MS, base_url=gemini.url)


def use_case(client, retriever=None) -> GenerateDraftUseCase:
    return GenerateDraftUseCase(client, "test-model", retriever or FakeRetriever())


def embedding_retriever(client) -> Retriever:
    return Retriever(GeminiEmbedder(client, "test-embedding"), FakeDB())


def timed(fn):
    started = time.perf_counter()
    result = fn()
    return result, time.perf_counter() - started


@pytest.mark.parametrize("status", [408, 429, 500, 503])
def test_the_draft_call_never_waits_out_retry_after(gemini, status):
    gemini.status = status  # with Retry-After: 3600

    response, elapsed = timed(lambda: use_case(draft_client(gemini)).generateDraft("Refund?", "Refund"))

    assert response.result == ResultTypes.RETRY
    assert str(status) in response.message
    assert len(gemini.requests) == 1
    assert elapsed < 2


@pytest.mark.parametrize("status", [408, 429, 500, 503])
def test_the_embedding_call_sends_one_request(gemini, status):
    gemini.status = status
    client = draft_client(gemini)

    response, elapsed = timed(
        lambda: use_case(client, embedding_retriever(client)).generateDraft("Refund?", "Refund")
    )

    assert response.result == ResultTypes.RETRY
    assert len(gemini.requests) == 1
    assert "embed" in gemini.requests[0].lower()
    assert elapsed < 2


def test_a_gemini_that_never_answers_costs_one_timeout_per_call(gemini):
    gemini.status = None
    client = draft_client(gemini)

    # The embedding call times out, so retrieval fails and the draft call is never made
    response, elapsed = timed(
        lambda: use_case(client, embedding_retriever(client)).generateDraft("Refund?", "Refund")
    )
    assert response.result == ResultTypes.RETRY
    assert len(gemini.requests) == 1
    assert elapsed < TIMEOUT_MS / 1000 * 2

    # The draft call times out
    gemini.requests.clear()
    response, elapsed = timed(lambda: use_case(client).generateDraft("Refund?", "Refund"))
    assert response.result == ResultTypes.RETRY
    assert len(gemini.requests) == 1
    assert elapsed < TIMEOUT_MS / 1000 * 2


def test_the_ingestion_client_still_retries_a_429(gemini):
    gemini.status = 429
    gemini.retry_after = "0"
    client = create_gemini_client("test-key", TIMEOUT_MS, INGEST_RETRY_OPTIONS, base_url=gemini.url)

    with pytest.raises(Exception):
        client.models.embed_content(model="test-embedding", contents="hi")

    assert len(gemini.requests) == 2
