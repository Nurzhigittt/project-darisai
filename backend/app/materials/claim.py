"""Acquiring a material from the queue and every fenced worker-side write."""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from typing import Any, Self
from uuid import UUID

import asyncpg
from pydantic import JsonValue

from app.db import Database
from app.materials.types import Kind, Language, LeaseLost, Probe, Step

_REAP = """
UPDATE materials SET status = 'failed', error_code = COALESCE(error_code, 'PROCESSING_CRASHED'),
       progress = NULL, locked_by = NULL, locked_until = NULL, finished_at = now(),
       updated_at = now()
 WHERE status = 'processing' AND locked_until < now() AND attempts >= $1
"""

_CLAIM = """
UPDATE materials SET status = 'processing', locked_by = $1,
       locked_until = now() + make_interval(secs => $2), attempts = attempts + 1,
       updated_at = now()
 WHERE id = (SELECT id FROM materials
              WHERE status IN ('uploaded', 'processing') AND run_after <= now()
                AND (locked_until IS NULL OR locked_until < now())
                AND NOT (status = 'processing' AND locked_until IS NOT NULL AND attempts >= $3)
              ORDER BY run_after, created_at FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING id, lecture_id, kind, language, offset_ms, storage_key, attempts, checkpoint
"""

_CLEAR_LOCK = "locked_by = NULL, locked_until = NULL"


@dataclass
class Claim:
    db: Database
    material_id: UUID
    lecture_id: UUID
    kind: Kind
    language: Language | None
    offset_ms: int
    storage_key: str | None
    attempt: int
    checkpoint: dict[str, JsonValue]
    token: str  # equals materials.locked_by

    @classmethod
    async def acquire(
        cls, db: Database, *, worker_id: str, lease_seconds: float, max_attempts: int
    ) -> Self | None:
        await db.execute(_REAP, max_attempts)
        token = f"{worker_id}/{secrets.token_hex(8)}"
        row = await db.fetchrow(_CLAIM, token, lease_seconds, max_attempts)
        if row is None:
            return None
        return cls(
            db=db,
            material_id=row["id"],
            lecture_id=row["lecture_id"],
            kind=row["kind"],
            language=row["language"],
            offset_ms=row["offset_ms"],
            storage_key=row["storage_key"],
            attempt=row["attempts"],
            checkpoint=dict(row["checkpoint"]),
            token=token,
        )

    async def _fenced(self, set_clause: str, *args: object) -> None:
        # The set clause is built from constants in this module; values are parameters.
        query = (
            f"UPDATE materials SET {set_clause}, updated_at = now() "  # noqa: S608
            "WHERE id = $1 AND locked_by = $2"
        )
        tag = await self.db.execute(query, self.material_id, self.token, *args)
        if int(tag.rsplit(" ", 1)[-1]) == 0:
            raise LeaseLost

    async def fence(self, connection: asyncpg.Connection[Any]) -> None:
        row = await connection.fetchrow(
            "SELECT 1 FROM materials WHERE id = $1 AND locked_by = $2 FOR UPDATE",
            self.material_id,
            self.token,
        )
        if row is None:
            raise LeaseLost

    async def heartbeat(self, lease_seconds: float) -> None:
        await self._fenced("locked_until = now() + make_interval(secs => $3)", lease_seconds)

    async def set_step(self, step: Step) -> None:
        await self._fenced("step = $3", step)

    async def set_progress(self, done: int, total: int, unit: str) -> None:
        await self._fenced(
            "progress = jsonb_build_object('unit', $3::text, 'done', $4::int, 'total', $5::int)",
            unit,
            done,
            total,
        )

    async def put_checkpoint(self, key: str, value: JsonValue) -> None:
        await self._fenced(
            "checkpoint = jsonb_set(checkpoint, ARRAY[$3::text], COALESCE($4::jsonb, 'null'::jsonb))", key, value
        )
        self.checkpoint[key] = value

    async def record_probe(self, probe: Probe) -> None:
        value: dict[str, JsonValue] = {}
        if probe.duration_ms is not None:
            value["duration_ms"] = probe.duration_ms
        if probe.page_count is not None:
            value["page_count"] = probe.page_count
        await self._fenced(
            "duration_ms = $3, page_count = $4, "
            "checkpoint = jsonb_set(checkpoint, '{probe}', $5::jsonb)",
            probe.duration_ms,
            probe.page_count,
            value,
        )
        self.checkpoint["probe"] = value

    async def complete(self) -> None:
        await self._fenced(
            "status = 'completed', step = NULL, error_code = NULL, progress = NULL, "
            f"checkpoint = '{{}}', {_CLEAR_LOCK}, finished_at = now()"
        )

    async def fail(self, code: str, *, step: Step) -> None:
        await self._fenced(
            f"status = 'failed', step = $4, error_code = $3, progress = NULL, {_CLEAR_LOCK}, "
            "finished_at = now()",
            code,
            step,
        )

    async def schedule_retry(self, code: str, *, delay_seconds: float) -> None:
        await self._fenced(
            f"error_code = $3, {_CLEAR_LOCK}, run_after = now() + make_interval(secs => $4)",
            code,
            delay_seconds,
        )

    async def release(self) -> None:
        await self._fenced(
            f"{_CLEAR_LOCK}, run_after = now(), attempts = GREATEST(attempts - 1, 0)"
        )
