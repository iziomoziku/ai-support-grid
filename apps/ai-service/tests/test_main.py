import json
import logging

import pytest
from fastapi.testclient import TestClient

import main
from main import app, get_draft_use_case
from retriever import Retriever
from fakes import fake_use_case, interaction, model_json, retrieved_chunk
from log_config import JsonFormatter

# Not used as a context manager, so the lifespan (Postgres pool + Gemini client) never runs;
# every endpoint test gets its use case from dependency_overrides instead.
client = TestClient(app)

TICKET = {
    "ticketId": "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
    "subject": "Refund",
    "message": "Please refund order 1234",
}


@pytest.fixture(autouse=True)
def fake_gemini():
    # Every test gets a fake client and retriever, so none of them can reach Gemini or Postgres
    use_case, fake = fake_use_case(
        interaction(
            model_json("Your refund is on its way.", ["order 1234 delivery date"], ["refund-policy#0"])
        ),
        chunks=[retrieved_chunk("refund-policy", 0)],
    )
    app.dependency_overrides[get_draft_use_case] = lambda: use_case
    yield fake
    app.dependency_overrides.clear()


def test_health():
    res = client.get("/health")

    assert res.status_code == 200
    assert res.json() == {"status": "success"}


def test_returns_the_generated_draft_for_a_valid_ticket(fake_gemini):
    res = client.post("/ai-service", json=TICKET)

    assert res.status_code == 200
    assert res.json() == {
        "result": "success",
        "data": "Your refund is on its way.",
        "missing_information": ["order 1234 delivery date"],
        "sources": ["refund-policy#0"],
        "message": None,
    }
    [call] = fake_gemini.interactions.calls
    assert "Subject: Refund" in call["input"]
    assert "Please refund order 1234" in call["input"]


def test_logs_the_request_with_its_ticket_id_and_no_customer_text(caplog):
    with caplog.at_level(logging.INFO):
        client.post("/ai-service", json=TICKET)

    [record] = [r for r in caplog.records if r.getMessage() == "draft request finished"]
    entry = json.loads(JsonFormatter("ai-service").format(record))
    assert entry["ticketId"] == TICKET["ticketId"]
    assert entry["result"] == "success"
    assert entry["sources"] == 1
    assert isinstance(entry["durationMs"], int)
    assert "refund order" not in json.dumps(entry)
    assert "Your refund" not in json.dumps(entry)


def test_returns_200_with_a_retry_result_when_gemini_fails():
    use_case, _ = fake_use_case(interaction("not json"))
    app.dependency_overrides[get_draft_use_case] = lambda: use_case

    res = client.post("/ai-service", json=TICKET)

    assert res.status_code == 200
    assert res.json()["result"] == "retry"
    assert res.json()["data"] is None


@pytest.mark.parametrize(
    "change",
    [
        {"ticketId": "not-a-uuid"},
        {"subject": ""},
        {"subject": "   "},
        {"message": "   "},
        {"subject": None},
        {"message": 42},
    ],
)
def test_rejects_an_invalid_ticket(change, fake_gemini):
    res = client.post("/ai-service", json={**TICKET, **change})

    assert res.status_code == 422
    assert fake_gemini.interactions.calls == []


@pytest.mark.parametrize("missing", ["ticketId", "subject", "message"])
def test_rejects_a_ticket_missing_a_field(missing):
    body = {key: value for key, value in TICKET.items() if key != missing}

    res = client.post("/ai-service", json=body)

    assert res.status_code == 422


def test_rejects_a_body_that_is_not_json():
    res = client.post(
        "/ai-service", content="hello", headers={"content-type": "text/plain"}
    )

    assert res.status_code == 422


class FakePool:
    """Stands in for the psycopg ConnectionPool the lifespan opens and closes."""

    def __init__(self, open_error: BaseException | None = None):
        self.open_error = open_error
        self.opened = 0
        self.closed = 0

    def open(self, wait=False):
        self.opened += 1
        if self.open_error:
            raise self.open_error

    def close(self):
        self.closed += 1


class TestStartup:
    @pytest.fixture(autouse=True)
    def real_provider(self, monkeypatch):
        app.dependency_overrides.clear()
        self.pool = FakePool()
        monkeypatch.setattr(main, "create_postgress_pool", lambda conn: self.pool)
        monkeypatch.setenv("GEMINI_API_KEY", "test-key")
        monkeypatch.setenv("GEMINI_MODEL", "gemini-test")
        monkeypatch.delenv("GEMINI_TIMEOUT_MS", raising=False)

    @pytest.mark.parametrize("name", ["GEMINI_API_KEY", "GEMINI_MODEL"])
    @pytest.mark.parametrize("value", [None, "", "   "])
    def test_fails_to_start_without_required_config(self, monkeypatch, name, value):
        if value is None:
            monkeypatch.delenv(name)
        else:
            monkeypatch.setenv(name, value)

        with pytest.raises(RuntimeError, match=f"missing environment variable {name}"):
            with TestClient(app):
                pass

    @pytest.mark.parametrize("value", ["0", "-5", "abc", "2.5"])
    def test_fails_to_start_with_an_invalid_timeout(self, monkeypatch, value):
        monkeypatch.setenv("GEMINI_TIMEOUT_MS", value)

        with pytest.raises(RuntimeError, match="GEMINI_TIMEOUT_MS"):
            with TestClient(app):
                pass

    def test_fails_to_start_when_postgres_is_unreachable(self, monkeypatch):
        self.pool.open_error = RuntimeError("pool open timed out")

        with pytest.raises(RuntimeError, match="pool open timed out"):
            with TestClient(app):
                pass

    def test_opens_the_pool_once_at_startup_and_closes_it_at_shutdown(self):
        with TestClient(app) as started:
            assert self.pool.opened == 1
            assert self.pool.closed == 0
            started.get("/health")
            started.get("/health")
            assert self.pool.opened == 1  # not per request

        assert self.pool.closed == 1

    def test_starts_with_the_configured_model_timeout_and_retriever(self, monkeypatch):
        monkeypatch.setenv("GEMINI_TIMEOUT_MS", "12000")

        with TestClient(app) as started:
            assert started.get("/health").status_code == 200
            use_case = app.state.draft_use_case

        assert use_case.model == "gemini-test"
        assert use_case.client._api_client._http_options.timeout == 12000
        assert isinstance(use_case.retriever, Retriever)
        assert use_case.retriever.db.pool is self.pool
