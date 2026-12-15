from pydantic import BaseModel, Field, StringConstraints
from uuid import UUID
from typing import Annotated
from enum import StrEnum

NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]

class TicketRecord(BaseModel):
    ticketId: UUID
    subject: NonEmptyStr
    message: NonEmptyStr

class ResultTypes(StrEnum):
    ERROR = 'error'
    SUCCESS = 'success'
    RETRY = 'retry'

class DraftResponse(BaseModel):
    result: ResultTypes
    data: str | None = None
    missing_information: list[str] = []
    sources: list[str] = []
    message: str | None = None

class ModelDraft(BaseModel):
    draft: NonEmptyStr = Field(
        description="The reply to the customer. Only states facts found in the knowledge base."
    )
    missing_information: list[NonEmptyStr] = Field(
        description="Each thing the customer asked about that the knowledge base does not cover. Empty when everything is covered."
    )
    sources: list[str] = Field(
        description=(
            "The labels of the knowledge base entries the draft relies on, copied exactly "
            "without the square brackets, e.g. \"refund-policy#1\". Only the label, never the entry text. "
            "Only cite entries that support something stated in the draft. Empty when no entry was used."
        )
    )
    
    
