import os
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Annotated

from dotenv import load_dotenv
from fastapi import Depends, FastAPI

from ai_service.generate_draft_use_case import GenerateDraftUseCase, create_gemini_client, require_env
from ai_service.schema import DraftResponse, TicketRecord

load_dotenv()

DEFAULT_GEMINI_TIMEOUT_MS = "25000"


def gemini_timeout_ms() -> int:
    raw = os.environ.get("GEMINI_TIMEOUT_MS", DEFAULT_GEMINI_TIMEOUT_MS).strip()
    if not raw.isdigit() or int(raw) <= 0:
        raise RuntimeError("GEMINI_TIMEOUT_MS must be a positive integer")
    return int(raw)

@lru_cache
def get_draft_use_case() -> GenerateDraftUseCase:
    client = create_gemini_client(require_env("GEMINI_API_KEY"), gemini_timeout_ms())
    return GenerateDraftUseCase(client, require_env("GEMINI_MODEL"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.dependency_overrides.get(get_draft_use_case, get_draft_use_case)()
    yield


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
