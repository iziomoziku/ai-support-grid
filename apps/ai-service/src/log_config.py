"""JSON logs with the same fields as the Node API and worker (pino):
level, time, service, message, then any extra fields.

Never put customer text (email, subject, message, draft) in a log line.
"""

import json
import logging
import sys
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any, Iterator

# Fields added to every line logged inside `log_context`, such as the ticketId
# of the request being handled. A ContextVar keeps concurrent requests apart.
_context: ContextVar[dict[str, Any]] = ContextVar("log_context", default={})

# Attributes every LogRecord has; anything else on a record came from `extra=`
_RECORD_FIELDS = set(vars(logging.makeLogRecord({}))) | {"message", "asctime", "color_message", "log_context"}

# Python's level names, written the way pino writes them
_LEVELS = {"DEBUG": "debug", "INFO": "info", "WARNING": "warn", "ERROR": "error", "CRITICAL": "fatal"}


@contextmanager
def log_context(**fields: Any) -> Iterator[None]:
    token = _context.set({**_context.get(), **fields})
    try:
        yield
    finally:
        _context.reset(token)


# Copies the context onto each record when it is created, so it is kept even if
# the record is formatted later or somewhere else (pytest's caplog, for example).
_base_factory = logging.getLogRecordFactory()


def _record_with_context(*args: Any, **kwargs: Any) -> logging.LogRecord:
    record = _base_factory(*args, **kwargs)
    record.log_context = _context.get()
    return record


if not getattr(_base_factory, "adds_log_context", False):
    _record_with_context.adds_log_context = True  # type: ignore[attr-defined]
    logging.setLogRecordFactory(_record_with_context)


class JsonFormatter(logging.Formatter):
    def __init__(self, service: str):
        super().__init__()
        self.service = service

    def format(self, record: logging.LogRecord) -> str:
        time = datetime.fromtimestamp(record.created, timezone.utc)
        entry: dict[str, Any] = {
            "level": _LEVELS.get(record.levelname, record.levelname.lower()),
            "time": time.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "service": self.service,
            **getattr(record, "log_context", {}),
        }
        entry.update({key: value for key, value in vars(record).items() if key not in _RECORD_FIELDS})
        if record.exc_info and record.exc_info[0] is not None:
            entry["error"] = {
                "type": record.exc_info[0].__name__,
                "message": str(record.exc_info[1]),
                "stack": self.formatException(record.exc_info),
            }
        entry["message"] = record.getMessage()
        return json.dumps(entry, default=str, separators=(",", ":"))


def configure_logging(service: str = "ai-service", level: int = logging.INFO) -> None:
    """Send every log line, including uvicorn's, through the JSON formatter on stdout."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter(service))
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    # uvicorn installs its own handlers before it imports the app; hand them to the root
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access", "fastapi"):
        named = logging.getLogger(name)
        named.handlers = []
        named.propagate = True
