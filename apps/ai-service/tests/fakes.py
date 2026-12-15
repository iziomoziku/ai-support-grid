import json

import httpx
from google.genai.interactions import Interaction

from generate_draft_use_case import GenerateDraftUseCase
from kb_repository import RetrievedChunk

REQUEST = httpx.Request("POST", "https://generativelanguage.googleapis.com/v1beta/interactions")

EMBEDDING_DIMENSIONS = 768


def interaction(text: str, status: str = "completed") -> Interaction:
    return Interaction.model_validate(
        {
            "status": status,
            "steps": [{"type": "model_output", "content": [{"type": "text", "text": text}]}],
        }
    )


def model_json(draft="Your refund is on its way.", missing_information=(), sources=()) -> str:
    return json.dumps(
        {"draft": draft, "missing_information": list(missing_information), "sources": list(sources)}
    )


def http_response(status: int) -> httpx.Response:
    return httpx.Response(status, request=REQUEST)


def retrieved_chunk(
    document_id="refund-policy",
    chunk_index=0,
    section="Standard Return Window",
    body="30 days from the date of delivery.",
    title="Refund & Return Policy",
    distance=0.3,
    tenant_id="default",
) -> RetrievedChunk:
    return RetrievedChunk(
        document_id=document_id,
        tenant_id=tenant_id,
        title=title,
        section=section,
        content=f"{title} > {section}\n\n{body}",
        chunk_index=chunk_index,
        distance=distance,
    )


class FakeInteractions:
    def __init__(self, outcome):
        self.outcome = outcome
        self.calls: list[dict] = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome


class FakeClient:
    """Stands in for genai.Client: `create` returns or raises `outcome`."""

    def __init__(self, outcome=None):
        self.interactions = FakeInteractions(interaction(model_json()) if outcome is None else outcome)


class FakeRetriever:
    """Stands in for Retriever: returns fixed chunks (or raises), records each call."""

    def __init__(self, chunks=None, error: BaseException | None = None):
        self.chunks = [retrieved_chunk()] if chunks is None else chunks
        self.error = error
        self.calls: list[tuple[str, str, str]] = []

    def retrieve(self, subject: str, message: str, tenant_id: str):
        self.calls.append((subject, message, tenant_id))
        if self.error:
            raise self.error
        return self.chunks


def fake_use_case(outcome=None, model="test-model", chunks=None, retriever=None):
    client = FakeClient(outcome)
    retriever = retriever or FakeRetriever(chunks)
    return GenerateDraftUseCase(client, model, retriever), client  # type: ignore[arg-type]


def vector(first: float = 1.0) -> list[float]:
    return [first] + [0.0] * (EMBEDDING_DIMENSIONS - 1)


class FakeEmbedder:
    """Stands in for GeminiEmbedder without calling Gemini."""

    model = "fake-embedding"

    def __init__(self):
        self.document_calls: list[list[str]] = []
        self.query_calls: list[str] = []

    def embed_documents(self, chunks):
        self.document_calls.append([c.content for c in chunks])
        return [vector() for _ in chunks]

    def embed_query(self, text: str) -> list[float]:
        self.query_calls.append(text)
        return vector()


class FakeDB:
    """Stands in for PostgresDB: `select` returns fixed rows and records the query."""

    def __init__(self, rows=()):
        self.rows = list(rows)
        self.selects: list[tuple[str, tuple]] = []

    def select(self, query, params):
        self.selects.append((query, params))
        return self.rows
