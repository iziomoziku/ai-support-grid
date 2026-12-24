import json
import logging

from log_config import JsonFormatter, log_context

logger = logging.getLogger("test_log_config")


def format_last(caplog) -> dict:
    return json.loads(JsonFormatter("ai-service").format(caplog.records[-1]))


def test_writes_the_shared_fields(caplog):
    with caplog.at_level(logging.INFO):
        logger.info("draft request finished", extra={"durationMs": 12})

    entry = format_last(caplog)

    assert set(entry) == {"level", "time", "service", "message", "durationMs"}
    assert entry["level"] == "info"
    assert entry["service"] == "ai-service"
    assert entry["message"] == "draft request finished"
    assert entry["durationMs"] == 12
    assert entry["time"].endswith("Z")


def test_names_levels_the_way_pino_does(caplog):
    with caplog.at_level(logging.DEBUG):
        logger.warning("slow")
        assert format_last(caplog)["level"] == "warn"
        logger.error("broken")
        assert format_last(caplog)["level"] == "error"


def test_adds_context_fields_only_inside_log_context(caplog):
    with caplog.at_level(logging.INFO):
        with log_context(ticketId="t-1"):
            logger.info("inside")
        inside = format_last(caplog)
        logger.info("outside")
        outside = format_last(caplog)

    assert inside["ticketId"] == "t-1"
    assert "ticketId" not in outside


def test_keeps_an_extra_field_with_the_same_name_as_a_context_field(caplog):
    with caplog.at_level(logging.INFO), log_context(ticketId="t-1"):
        logger.info("x", extra={"result": "success"})

    entry = format_last(caplog)

    assert entry["ticketId"] == "t-1"
    assert entry["result"] == "success"


def test_includes_the_exception_type_message_and_stack(caplog):
    with caplog.at_level(logging.ERROR):
        try:
            raise KeyError("boom")
        except KeyError:
            logger.exception("unexpected error generating draft")

    entry = format_last(caplog)

    assert entry["error"]["type"] == "KeyError"
    assert "boom" in entry["error"]["message"]
    assert "Traceback" in entry["error"]["stack"]
