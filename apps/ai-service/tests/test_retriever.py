from config import CONFIG
from kb_repository import search_chunks
from retriever import Retriever
from fakes import FakeDB, FakeEmbedder, vector


def row(document_id="refund-policy", chunk_index=0, distance=0.3):
    # Column order of search_chunks' SELECT:
    # document_id, tenant_id, section, content, chunk_index, title, distance
    return (document_id, "default", "Window", "Refunds > Window\n\n30 days.", chunk_index, "Refunds", distance)


def test_embeds_subject_and_message_as_one_query():
    embedder = FakeEmbedder()
    retriever = Retriever(embedder, FakeDB())  # type: ignore[arg-type]

    retriever.retrieve("Refund", "Please refund order 1234", "default")

    assert embedder.query_calls == ["Refund Please refund order 1234"]
    assert embedder.document_calls == []  # queries must not use the document task type


def test_keeps_chunks_at_or_under_the_threshold_and_drops_the_rest():
    t = CONFIG.THRESHOLD
    db = FakeDB([row(chunk_index=0, distance=t - 0.1), row(chunk_index=1, distance=t), row(chunk_index=2, distance=t + 0.01)])
    retriever = Retriever(FakeEmbedder(), db)  # type: ignore[arg-type]

    chunks = retriever.retrieve("Refund", "40 days?", "default")

    assert [c.chunk_index for c in chunks] == [0, 1]


def test_returns_nothing_when_every_chunk_is_too_far():
    db = FakeDB([row(distance=CONFIG.THRESHOLD + 0.05)])
    retriever = Retriever(FakeEmbedder(), db)  # type: ignore[arg-type]

    assert retriever.retrieve("Hi", "What's your CEO's name?", "default") == []


def test_searches_the_given_tenant():
    db = FakeDB()
    retriever = Retriever(FakeEmbedder(), db)  # type: ignore[arg-type]

    retriever.retrieve("Refund", "40 days?", "tenant-b")

    [(query, params)] = db.selects
    assert "tenant_id = %s" in query
    assert params[1] == "tenant-b"


def test_search_sends_the_vector_tenant_and_limit_nearest_first():
    db = FakeDB()

    search_chunks(vector(0.5), 3, db, "default")  # type: ignore[arg-type]

    [(query, params)] = db.selects
    assert "<=> %s::vector" in query
    assert "ORDER BY distance ASC" in query
    assert params == (str(vector(0.5)), "default", 3)


def test_search_maps_rows_to_chunks_with_source_metadata():
    db = FakeDB([row("shipping-policy", 2, 0.27)])

    [chunk] = search_chunks(vector(), 3, db)  # type: ignore[arg-type]

    assert chunk.document_id == "shipping-policy"
    assert chunk.chunk_index == 2
    assert chunk.title == "Refunds"
    assert chunk.section == "Window"
    assert chunk.tenant_id == "default"
    assert chunk.distance == 0.27
