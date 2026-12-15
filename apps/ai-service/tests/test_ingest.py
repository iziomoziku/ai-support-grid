"""Ingestion against the real Postgres (pgvector). Skipped when the database is unreachable.

Uses only document ids starting with 'test-' and deletes them before and after each test.
"""

import pytest
from psycopg_pool import PoolTimeout

from config import CONFIG
from db import PostgresDB, create_postgress_pool
from ingest import ingest
from fakes import FakeEmbedder

DOC = """---
id: test-refunds
title: Test Refunds
---

## Window
30 days.

## Fees
$12 restocking fee.
"""

CLEANUP = "delete from kb_documents where document_id like 'test-%%'"


@pytest.fixture
def db():
    pool = create_postgress_pool(CONFIG.CONN)
    try:
        pool.open(wait=True, timeout=5)
    except PoolTimeout:
        pool.close()
        pytest.skip("needs a running Postgres at DATABASE_URL")
    db = PostgresDB(pool)
    db.insert(CLEANUP, ())
    yield db
    db.insert(CLEANUP, ())
    pool.close()


def chunk_count(db) -> int:
    return db.select("select count(*) from kb_chunks where document_id = 'test-refunds'", ())[0][0]


def test_reingesting_an_unchanged_document_adds_no_rows_and_skips_embedding(db, tmp_path):
    (tmp_path / "refunds.md").write_text(DOC)
    embedder = FakeEmbedder()

    first = ingest(db, embedder, tmp_path)
    second = ingest(db, embedder, tmp_path)

    assert first == {"indexed": 1, "unchanged": 0}
    assert second == {"indexed": 0, "unchanged": 1}
    assert chunk_count(db) == 2
    assert len(embedder.document_calls) == 1


def test_editing_a_document_reembeds_it(db, tmp_path):
    path = tmp_path / "refunds.md"
    path.write_text(DOC)
    ingest(db, FakeEmbedder(), tmp_path)

    path.write_text(DOC.replace("30 days.", "45 days."))
    embedder = FakeEmbedder()
    ingest(db, embedder, tmp_path)

    assert len(embedder.document_calls) == 1
    [(content,)] = db.select(
        "select content from kb_chunks where document_id = 'test-refunds' and chunk_index = 0", ()
    )
    assert "45 days." in content
    assert chunk_count(db) == 2  # updated in place, not duplicated


def test_removing_a_section_deletes_its_chunk(db, tmp_path):
    path = tmp_path / "refunds.md"
    path.write_text(DOC)
    ingest(db, FakeEmbedder(), tmp_path)

    path.write_text(DOC.split("## Fees")[0])
    ingest(db, FakeEmbedder(), tmp_path)

    assert chunk_count(db) == 1


def test_stores_source_metadata_and_the_embedding_model(db, tmp_path):
    (tmp_path / "refunds.md").write_text(DOC)

    ingest(db, FakeEmbedder(), tmp_path)

    rows = db.select(
        """select d.title, d.source_path, c.tenant_id, c.section, c.chunk_index, c.embedding_model
           from kb_chunks c join kb_documents d using (document_id)
           where c.document_id = 'test-refunds' order by c.chunk_index""",
        (),
    )
    assert rows == [
        ("Test Refunds", "refunds.md", "default", "Window", 0, "fake-embedding"),
        ("Test Refunds", "refunds.md", "default", "Fees", 1, "fake-embedding"),
    ]
