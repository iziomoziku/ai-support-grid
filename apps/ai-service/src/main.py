import logging
import os
import time
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Annotated
from config import gemini_timeout_ms
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Request
from embeddings import GeminiEmbedder
from generate_draft_use_case import GenerateDraftUseCase
from config import require_env, create_gemini_client
from schema import DraftResponse, ResultTypes, TicketRecord
from config import CONFIG
from db import create_postgress_pool, PostgresDB
from retriever import Retriever
from log_config import configure_logging, log_context


load_dotenv()
configure_logging("ai-service")
logger = logging.getLogger(__name__)

# @lru_cache
def get_draft_use_case(request: Request) -> GenerateDraftUseCase:
    return request.app.state.draft_use_case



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
    # Every line logged while drafting carries the ticketId, like the worker's lines
    with log_context(ticketId=str(ticket.ticketId)):
        started = time.perf_counter()
        response = use_case.generateDraft(ticket.message, ticket.subject)
        fields = {
            "result": response.result.value,
            "durationMs": round((time.perf_counter() - started) * 1000),
            "sources": len(response.sources),
            "missingInformation": len(response.missing_information),
        }
        if response.message:
            fields["reason"] = response.message
        level = logging.INFO if response.result == ResultTypes.SUCCESS else logging.WARNING
        logger.log(level, "draft request finished", extra=fields)
        return response
