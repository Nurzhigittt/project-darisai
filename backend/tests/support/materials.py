from __future__ import annotations

import json
import secrets
from uuid import UUID

from app.db import Database


async def insert_material(
    db: Database,
    *,
    lecture_id: UUID,
    kind: str = "pdf",
    status: str = "uploaded",
    sha256: str | None = None,
    storage_key: str | None = None,
    filename: str = "lecture.pdf",
    checkpoint: dict[str, object] | None = None,
    **columns: object,
) -> UUID:
    """Insert a materials row by SQL; extra keyword arguments are raw column values."""

    mime_type = "application/pdf" if kind == "pdf" else "audio/mpeg"
    values: dict[str, object] = {
        "lecture_id": lecture_id,
        "kind": kind,
        "status": status,
        "original_filename": filename,
        "mime_type": mime_type,
        "size_bytes": 1024,
        "sha256": sha256 if sha256 is not None else secrets.token_hex(32),
        "storage_key": storage_key,
        "checkpoint": json.dumps(checkpoint or {}),
    }
    values.update(columns)
    names = list(values)
    placeholders = ", ".join(
        f"${index}::jsonb" if name in {"checkpoint", "progress", "warnings"} else f"${index}"
        for index, name in enumerate(names, start=1)
    )
    arguments = [
        json.dumps(value) if name in {"progress", "warnings"} else value
        for name, value in values.items()
    ]
    # Column names come from this module and trusted test code, never from user input.
    query = (
        f"INSERT INTO materials ({', '.join(names)}) "  # noqa: S608
        f"VALUES ({placeholders}) RETURNING id"
    )
    result = await db.fetchval(query, *arguments)
    assert isinstance(result, UUID)
    return result


async def insert_fragment(
    db: Database,
    *,
    lecture_id: UUID,
    kind: str = "transcript",
    material_id: UUID | None = None,
    page: int | None = None,
    ordinal: int = 0,
    start_ms: int | None = 0,
    end_ms: int | None = 1000,
    text: str = "Pressure is force per unit area.",
    embedding: list[float] | None = None,
) -> UUID:
    """Insert a transcript_segments row; a document fragment needs start_ms=end_ms=None."""

    vector = "[" + ",".join(str(value) for value in embedding) + "]" if embedding else None
    result = await db.fetchval(
        """
        INSERT INTO transcript_segments
            (lecture_id, kind, material_id, page, ordinal, start_ms, end_ms, text, embedding)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector)
        RETURNING id
        """,
        lecture_id,
        kind,
        material_id,
        page,
        ordinal,
        start_ms,
        end_ms,
        text,
        vector,
    )
    assert isinstance(result, UUID)
    return result
