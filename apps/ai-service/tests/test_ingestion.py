import pytest

from ingestion import chunk_document, load_documents, parse_document

DOC = """---
id: test-refunds
title: Test Refunds
---

## Window
30 days.

## Fees
$12 restocking fee.
"""


def test_reads_the_metadata_from_frontmatter():
    doc = parse_document(DOC, "refunds.md")

    assert doc.id == "test-refunds"
    assert doc.title == "Test Refunds"
    assert doc.tenant == "default"
    assert doc.source_path == "refunds.md"


def test_reads_the_tenant_when_given():
    doc = parse_document(DOC.replace("title:", "tenant_id: acme\ntitle:"), "refunds.md")

    assert doc.tenant == "acme"


def test_the_hash_changes_only_when_the_file_changes():
    # This is what makes re-ingestion skip unchanged documents
    same = parse_document(DOC, "refunds.md")
    again = parse_document(DOC, "refunds.md")
    edited = parse_document(DOC.replace("30 days.", "45 days."), "refunds.md")

    assert same.hash == again.hash
    assert same.hash != edited.hash


def test_makes_one_chunk_per_section_with_the_title_and_section_in_the_text():
    doc = parse_document(DOC, "refunds.md")

    chunks = chunk_document(doc.body, doc.title)

    assert [c.section for c in chunks] == ["Window", "Fees"]
    assert [c.chunk_index for c in chunks] == [0, 1]
    assert chunks[0].content.startswith("Test Refunds > Window\n\n")
    assert "30 days." in chunks[0].content
    assert "$12 restocking fee." in chunks[1].content
    assert "30 days." not in chunks[1].content


def test_chunk_hashes_differ_per_section():
    doc = parse_document(DOC, "refunds.md")

    chunks = chunk_document(doc.body, doc.title)

    assert chunks[0].hash != chunks[1].hash


def test_rejects_a_document_without_an_id():
    with pytest.raises(ValueError, match="Id is needed"):
        parse_document(DOC.replace("id: test-refunds\n", ""), "refunds.md")


def test_rejects_a_document_without_a_title():
    with pytest.raises(ValueError, match="title is needed"):
        parse_document(DOC.replace("title: Test Refunds\n", ""), "refunds.md")


def test_loads_every_markdown_file_in_the_folder(tmp_path):
    (tmp_path / "refunds.md").write_text(DOC)
    (tmp_path / "shipping.md").write_text(DOC.replace("test-refunds", "test-shipping"))
    (tmp_path / "notes.txt").write_text("ignored")

    docs = load_documents(tmp_path)

    assert sorted(d.id for d in docs) == ["test-refunds", "test-shipping"]


def test_rejects_two_files_with_the_same_id(tmp_path):
    (tmp_path / "a.md").write_text(DOC)
    (tmp_path / "b.md").write_text(DOC)

    with pytest.raises(ValueError, match="same id"):
        load_documents(tmp_path)


def test_rejects_an_empty_folder(tmp_path):
    with pytest.raises(ValueError, match="no files"):
        load_documents(tmp_path)
