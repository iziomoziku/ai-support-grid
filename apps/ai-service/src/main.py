import os
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Annotated
from config import gemini_timeout_ms
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Request
from embeddings import GeminiEmbedder
from generate_draft_use_case import GenerateDraftUseCase
from config import require_env, create_gemini_client
from schema import DraftResponse, TicketRecord
from config import CONFIG
from db import create_postgress_pool, PostgresDB
from retriever import Retriever


load_dotenv()

# @lru_cache
def get_draft_use_case(request: Request) -> GenerateDraftUseCase:
    return request.app.state.draft_use_case

# @lru_cache
# def get_db(request: Request) -> PostgresDB:
#     return request.app.state.db


@asynccontextmanager
async def lifespan(app: FastAPI):
    client = create_gemini_client(require_env("GEMINI_API_KEY"), gemini_timeout_ms())
    db_pool = create_postgress_pool(CONFIG.CONN)
    db_pool.open(wait=True)
    
    embedder = GeminiEmbedder(client, CONFIG.MODEL)
    db = PostgresDB(db_pool)
    retriever = Retriever(embedder, db)

    draft_use_case = GenerateDraftUseCase(client, require_env("GEMINI_MODEL"), retriever)

    app.state.draft_use_case = draft_use_case
    
    # app.dependency_overrides.get(get_draft_use_case, get_draft_use_case)()
    yield
    db_pool.close()


app = FastAPI(lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "success"}

@app.post("/ai-service")
def createDraft(
    ticket: TicketRecord,
    use_case: Annotated[GenerateDraftUseCase, Depends(get_draft_use_case)],
) -> DraftResponse:
    return use_case.generateDraft(ticket.message, ticket.subject)
