from pydantic import BaseModel
from ingestion import load_documents, chunk_document, Document, Chunk
import psycopg
from typing import Any, LiteralString, Self
from psycopg_pool import ConnectionPool
from pathlib import Path
from google.genai.types import ContentEmbedding
from embeddings import GeminiEmbedder
from config import INGEST_RETRY_OPTIONS, require_env, create_gemini_client
from kb_repository import is_up_to_date, save_document
import os
from dotenv import load_dotenv
from db import PostgresDB
import psycopg
from db import create_postgress_pool, PostgresDB
from config import CONFIG




DEFAULT_GEMINI_TIMEOUT_MS = "25000"

def gemini_timeout_ms() -> int:
    raw = os.environ.get("GEMINI_TIMEOUT_MS", DEFAULT_GEMINI_TIMEOUT_MS).strip()
    if not raw.isdigit() or int(raw) <= 0:
        raise RuntimeError("GEMINI_TIMEOUT_MS must be a positive integer")
    return int(raw)


class IngestStatus(BaseModel):
    indexed: int    
    unchanged: int    

def ingest(db: PostgresDB, embedder: GeminiEmbedder, dir: Path):

    indexed = 0
    unchanged = 0
    
    docs = load_documents(dir)
    for doc in docs:
        is_doc_up_to_date = is_up_to_date(doc=doc, db=db, model=embedder.model)
        
        if is_doc_up_to_date:
            unchanged = unchanged + 1
            print(f"unchagned - {doc.source_path}")

            
        else:
            chunks = chunk_document(doc.body, doc.title)
            embeddings = embedder.embed_documents(chunks)
            
            try:
                save_document(db=db, doc=doc, chunks=chunks, embeddings=embeddings, model=embedder.model)
                indexed = indexed + 1
                print(f"indexed - {doc.source_path}")

            except Exception as e:
                raise e
        
        
    return {"indexed":indexed, "unchanged":unchanged}

if __name__ == "__main__":
    load_dotenv()
    
    path = Path(__file__).resolve().parent.parent / "knowledge_base"
    model = require_env("GEMINI_EMBEDDING_MODEL")
    client = create_gemini_client(
        require_env("GEMINI_API_KEY"), gemini_timeout_ms(), INGEST_RETRY_OPTIONS
    )
    
    with create_postgress_pool(CONFIG.CONN) as db_pool:
        db_pool.open(wait=True)
        db = PostgresDB(db_pool)
        print(ingest(db, GeminiEmbedder(client, model), path))
        

    
    
    