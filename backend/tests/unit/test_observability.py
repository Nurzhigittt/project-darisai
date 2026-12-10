from __future__ import annotations

import json
import logging
import sys

from app.observability import JsonFormatter

MATERIAL_EVENTS = (
    "material_submitted",
    "material_claimed",
    "material_step_completed",
    "material_retry_scheduled",
    "material_completed",
    "material_failed",
    "material_deleted",
    "materials_purged",
    "worker_started",
    "worker_stopped",
    "retrieval_truncated",
)


def material_record(**extras: object) -> logging.LogRecord:
    record = logging.LogRecord(
        name="daris.materials",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="material event",
        args=(),
        exc_info=None,
    )
    for key, value in extras.items():
        setattr(record, key, value)
    return record


def test_formatter_does_not_emit_exception_text_or_professor_identifier() -> None:
    record = logging.LogRecord(
        name="daris.test",
        level=logging.ERROR,
        pathname=__file__,
        lineno=1,
        msg="request failed %s",
        args=("placeholder-raw-token",),
        exc_info=None,
    )
    record.professor_id = "person-identifier"
    record.reason = "192.0.2.10"
    record.event = "placeholder-raw-token"
    try:
        raise RuntimeError("raw-token-and-personal-data")
    except RuntimeError:
        record.exc_info = sys.exc_info()

    formatted = JsonFormatter().format(record)
    assert "person-identifier" not in formatted
    assert "192.0.2.10" not in formatted
    assert "placeholder-raw-token" not in formatted
    assert "raw-token-and-personal-data" not in formatted
    assert '"error_type":"RuntimeError"' in formatted


def test_material_events_and_fields_are_allowlisted() -> None:
    material_id = "0b4e7a6c-0c1f-4f43-9d55-6a3f1c2b9e10"
    formatted = JsonFormatter().format(
        material_record(
            event="material_failed",
            material_id=material_id,
            step="extract",
            attempt=2,
            filename="sentinel-lecture-notes.pdf",
        )
    )
    payload = json.loads(formatted)
    assert payload["event"] == "material_failed"
    assert payload["material_id"] == material_id
    assert payload["step"] == "extract"
    assert payload["attempt"] == 2
    assert "filename" not in payload
    assert "sentinel-lecture-notes.pdf" not in formatted
    for event in MATERIAL_EVENTS:
        assert json.loads(JsonFormatter().format(material_record(event=event)))["event"] == event


def test_unknown_events_are_still_dropped() -> None:
    for event in ("material_exploded", "material_failed sentinel-lecture-notes.pdf", 7):
        formatted = JsonFormatter().format(material_record(event=event))
        assert "event" not in json.loads(formatted)
        assert "sentinel-lecture-notes.pdf" not in formatted
