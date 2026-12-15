from kb_repository import RetrievedChunk
from embeddings import GeminiEmbedder
from config import CONFIG
from kb_repository import search_chunks
from psycopg_pool import ConnectionPool
import psycopg
from typing import Any
from db import PostgresDB



class Retriever:
    
    def __init__(self, geminiEmbedder: GeminiEmbedder, db: PostgresDB) -> None:
        self.embedder = geminiEmbedder
        self.db = db

    def retrieve(self, subject: str, message: str, tenant_id: str) -> list[RetrievedChunk]:
        content = f"{subject} {message}"
        embeddings = self.embedder.embed_query(content)
        retrievedChunks = search_chunks(embeddings, 3, self.db, tenant_id)
        relevantChunks = [chunk for chunk in retrievedChunks if chunk.distance <= CONFIG.THRESHOLD]
        
        return relevantChunks