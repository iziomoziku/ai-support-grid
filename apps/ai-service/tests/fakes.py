import json

import httpx
from google.genai.interactions import Interaction

from ai_service.generate_draft_use_case import GenerateDraftUseCase

REQUEST = httpx.Request("POST", "https://generativelanguage.googleapis.com/v1beta/interactions")


def interaction(text: str, status: str = "completed") -> Interaction:
    return Interaction.model_validate(
        {
            "status": status,
            "steps": [{"type": "model_output", "content": [{"type": "text", "text": text}]}],
        }
    )


def model_json(draft="Your refund is on its way.", missing_information=()) -> str:
    return json.dumps({"draft": draft, "missing_information": list(missing_information)})


def http_response(status: int) -> httpx.Response:
    return httpx.Response(status, request=REQUEST)


class FakeInteractions:
    def __init__(self, outcome):
        self.outcome = outcome
        self.calls: list[dict] = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome


class FakeClient:
    """Stands in for genai.Client: `create` returns or raises `outcome`."""

    def __init__(self, outcome=None):
        self.interactions = FakeInteractions(interaction(model_json()) if outcome is None else outcome)


def fake_use_case(outcome=None, model="test-model"):
    client = FakeClient(outcome)
    return GenerateDraftUseCase(client, model), client  # type: ignore[arg-type]
