from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from app.axiom.transcript import TranscriptService
from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.realtime.connection import ConnectionManager
from app.realtime.ripple_runtime import RippleRuntime
from app.redis_client import RedisClient
from app.schemas.axiom import TranscriptSegmentIn
from app.schemas.demo import (
    DemoCleanupOut,
    DemoLectureCreate,
    DemoLectureOut,
    DemoResetOut,
    DemoScenarioOut,
)
from app.security import generate_join_code
from app.services.concepts import ConceptCatalogService
from app.services.lectures import CourseService
from app.services.tokens import session_epoch_key

DEMO_DIR = Path(__file__).resolve().parent.parent / "demo" / "scenarios"
SCENARIOS = {"bernoulli_ru": "bernoulli_ru.json"}
DEMO_COURSE_TITLE = "DärisAI Synthetic Demo Lab"


class DemoService:
    """Isolated synthetic lecture creation and reset for the CyberKórme stand.

    Every mutation is scoped by a `demo_sessions` row owned by the professor and
    by `lectures.is_demo=true`. A reset advances `lectures.session_epoch`, so
    credentials and signed Replay capabilities from the previous run are dead
    even when the same lecture UUID is started again.
    """

    def __init__(
        self,
        db: Database,
        settings: Settings,
        courses: CourseService,
        transcripts: TranscriptService,
        concepts: ConceptCatalogService,
        redis: RedisClient,
        connections: ConnectionManager,
        ripple: RippleRuntime,
    ) -> None:
        self._reset_lock = asyncio.Lock()
        self._db = db
        self._settings = settings
        self._courses = courses
        self._transcripts = transcripts
        self._concepts = concepts
        self._redis = redis
        self._connections = connections
        self._ripple = ripple

    def _fixture(self, scenario: str) -> tuple[dict[str, Any], Path]:
        filename = SCENARIOS.get(scenario)
        if filename is None:
            raise AppError(404, "SCENARIO_NOT_FOUND", "Unknown synthetic demo scenario.")
        path = DEMO_DIR / filename
        if not path.is_file():
            raise AppError(503, "SCENARIO_UNAVAILABLE", "The demo scenario is unavailable.")
        return json.loads(path.read_text(encoding="utf-8")), path

    async def list_scenarios(self) -> list[DemoScenarioOut]:
        result: list[DemoScenarioOut] = []
        for key, filename in SCENARIOS.items():
            data = json.loads((DEMO_DIR / filename).read_text(encoding="utf-8"))
            result.append(
                DemoScenarioOut(
                    key=key,
                    title=str(data.get("title") or key),
                    language=str(data.get("language") or "en"),
                    segment_count=len(data.get("segments") or []),
                )
            )
        return result

    async def create(
        self, professor_id: UUID, body: DemoLectureCreate
    ) -> DemoLectureOut:
        data, _ = self._fixture(body.scenario)
        language = str(data.get("language") or "en")
        if language not in {"ru", "kk", "en"}:
            raise AppError(422, "INVALID_SCENARIO", "The scenario language is unsupported.")
        course = await self._courses.create(professor_id, DEMO_COURSE_TITLE)
        run_id = uuid4()
        expires_at = datetime.now(UTC) + timedelta(
            minutes=self._settings.demo_session_ttl_minutes
        )
        title = (body.title or str(data.get("title") or "Synthetic demo lecture")).strip()
        lecture: dict[str, Any] | None = None
        for _ in range(10):
            join_code = generate_join_code()
            try:
                lecture = await self._db.fetchrow(
                    """
                    INSERT INTO lectures
                        (course_id, professor_id, title, language, join_code,
                         is_demo, demo_run_id)
                    VALUES ($1, $2, $3, $4, $5, true, $6)
                    RETURNING *
                    """,
                    course.id,
                    professor_id,
                    title[:200],
                    language,
                    join_code,
                    run_id,
                )
                break
            except Exception as exc:
                if "join_code" not in str(exc).lower():
                    raise
        if lecture is None:
            raise AppError(503, "SERVICE_UNAVAILABLE", "Could not allocate a demo join code.")
        try:
            segments = [
                TranscriptSegmentIn(
                    start_ms=int(item["start_ms"]),
                    end_ms=int(item["end_ms"]),
                    text=str(item["text"]),
                )
                for item in data.get("segments") or []
            ]
            if not segments:
                raise AppError(503, "SCENARIO_UNAVAILABLE", "The scenario has no transcript.")
            imported = await self._transcripts.import_segments(
                lecture_id=lecture["id"],
                language=language,
                segments=segments,
                source="fixture",
            )
            await self._concepts.ensure_for_lecture(lecture["id"])
            await self._db.execute(
                """
                INSERT INTO demo_sessions
                    (lecture_id, professor_id, scenario, synthetic, expires_at)
                VALUES ($1, $2, $3, true, $4)
                """,
                lecture["id"],
                professor_id,
                body.scenario,
                expires_at,
            )
        except Exception:
            await self._db.execute("DELETE FROM lectures WHERE id = $1", lecture["id"])
            raise
        return DemoLectureOut(
            lecture_id=lecture["id"],
            course_id=course.id,
            title=title,
            language=language,
            status=lecture["status"],
            join_code=lecture["join_code"],
            join_url=f"{self._settings.app_base_url.rstrip('/')}/join/{lecture['join_code']}",
            scenario=body.scenario,
            transcript_segments=imported.segments,
            expires_at=expires_at,
        )

    async def _owned_session(
        self, lecture_id: UUID, professor_id: UUID
    ) -> dict[str, Any]:
        row = await self._db.fetchrow(
            """
            SELECT s.*, l.session_epoch, l.course_id
            FROM demo_sessions s
            JOIN lectures l ON l.id = s.lecture_id
            WHERE s.lecture_id = $1 AND s.professor_id = $2 AND l.is_demo = true
            """,
            lecture_id,
            professor_id,
        )
        if row is None:
            raise AppError(404, "NOT_FOUND", "Synthetic demo lecture not found.")
        return row

    async def _purge_redis(self, lecture_id: UUID, *, keep_epoch: bool = False) -> None:
        """Remove every Redis key bound to this lecture, including token hashes."""
        keys: set[str] = set()
        registry = f"daris:signal_tokens:{lecture_id}"
        hashes = await self._redis.client.smembers(registry)
        for token_hash in hashes:
            keys.add(f"daris:signal_token:{token_hash}")
        async for key in self._redis.client.scan_iter(
            match=f"*{lecture_id}*", count=250
        ):
            keys.add(str(key))
        if keep_epoch:
            keys.discard(session_epoch_key(lecture_id))
        batch: list[str] = []
        for key in keys:
            batch.append(key)
            if len(batch) >= 200:
                await self._redis.client.delete(*batch)
                batch.clear()
        if batch:
            await self._redis.client.delete(*batch)

    async def _teardown_lecture(self, lecture_id: UUID) -> None:
        await self._purge_redis(lecture_id)
        await self._connections.close_students(
            lecture_id, code=4401, reason="demo session ended", delay=0
        )
        self._ripple.invalidate_lecture(lecture_id)

    async def reset(self, lecture_id: UUID, professor_id: UUID) -> DemoResetOut:
        # One API worker owns demo lifecycle and socket teardown.
        async with self._reset_lock:
            return await self._reset_locked(lecture_id, professor_id)

    async def _reset_locked(self, lecture_id: UUID, professor_id: UUID) -> DemoResetOut:
        session = await self._owned_session(lecture_id, professor_id)
        if session["expires_at"] <= datetime.now(UTC):
            raise AppError(410, "DEMO_EXPIRED", "This demo session has expired.")
        epoch_key = session_epoch_key(lecture_id)
        old_epoch = int(session["session_epoch"])
        new_epoch = old_epoch + 1
        try:
            async with self._db.transaction() as connection:
                current = await connection.fetchrow(
                    "SELECT session_epoch FROM lectures "
                    "WHERE id = $1 AND is_demo = true FOR UPDATE",
                    lecture_id,
                )
                if current is None:
                    raise AppError(404, "NOT_FOUND", "Synthetic demo lecture not found.")
                old_epoch = int(current["session_epoch"])
                new_epoch = old_epoch + 1
                await self._redis.client.set(epoch_key, str(new_epoch))
                await connection.execute(
                    "DELETE FROM signal_buckets WHERE lecture_id = $1", lecture_id
                )
                await connection.execute(
                    "DELETE FROM lecture_minutes WHERE lecture_id = $1", lecture_id
                )
                await connection.execute(
                    "DELETE FROM confusion_clusters WHERE lecture_id = $1", lecture_id
                )
                await connection.execute(
                    "DELETE FROM insights WHERE lecture_id = $1", lecture_id
                )
                await connection.execute(
                    """
                    UPDATE lectures
                    SET status = 'scheduled', started_at = NULL, ended_at = NULL,
                        paused_at = NULL, paused_total_ms = 0, accepted_signals = 0,
                        unique_participants = NULL, peak_active_participants = NULL,
                        session_epoch = $2, updated_at = now()
                    WHERE id = $1 AND is_demo = true
                    """,
                    lecture_id,
                    new_epoch,
                )
                await connection.execute(
                    """
                    UPDATE lecture_groups
                    SET accepted_signals = 0, unique_participants = NULL
                    WHERE lecture_id = $1
                    """,
                    lecture_id,
                )
                await connection.execute(
                    "UPDATE demo_sessions SET last_reset_at = now() WHERE lecture_id = $1",
                    lecture_id,
                )
                segments = await connection.fetchval(
                    "SELECT count(*) FROM transcript_segments "
                    "WHERE lecture_id = $1 AND kind = 'transcript'",
                    lecture_id,
                )
                # Keep joins on the old DB snapshot fenced through cleanup.
                await self._purge_redis(lecture_id, keep_epoch=True)
        except BaseException:
            # Reconcile an ambiguous commit before reopening the previous generation.
            persisted = await self._db.fetchval(
                "SELECT session_epoch FROM lectures WHERE id = $1", lecture_id
            )
            if persisted == old_epoch:
                await self._redis.client.eval(
                    """
                    if redis.call('GET', KEYS[1]) == ARGV[1] then
                        redis.call('SET', KEYS[1], ARGV[2])
                    end
                    """, 1, epoch_key, new_epoch, old_epoch,
                )
            raise
        await self._connections.close_students(
            lecture_id, code=4401, reason="demo session reset", delay=0
        )
        self._ripple.invalidate_lecture(lecture_id)
        return DemoResetOut(
            lecture_id=lecture_id,
            status="scheduled",
            transcript_segments=int(segments or 0),
        )

    async def delete(self, lecture_id: UUID, professor_id: UUID) -> None:
        await self._owned_session(lecture_id, professor_id)
        lecture = await self._db.fetchrow(
            "SELECT course_id FROM lectures WHERE id = $1 AND is_demo = true", lecture_id
        )
        await self._db.execute(
            """
            DELETE FROM lectures
            WHERE id = $1 AND is_demo = true
              AND EXISTS (
                  SELECT 1 FROM demo_sessions s
                  WHERE s.lecture_id = lectures.id AND s.professor_id = $2
              )
            """,
            lecture_id,
            professor_id,
        )
        await self._teardown_lecture(lecture_id)
        if lecture is not None:
            await self._db.execute(
                """
                DELETE FROM courses
                WHERE id = $1 AND professor_id = $2 AND title = $3
                  AND NOT EXISTS (SELECT 1 FROM lectures WHERE course_id = $1)
                """,
                lecture["course_id"],
                professor_id,
                DEMO_COURSE_TITLE,
            )

    async def cleanup(self, professor_id: UUID) -> DemoCleanupOut:
        rows = await self._db.fetch(
            """
            SELECT lecture_id FROM demo_sessions
            WHERE professor_id = $1 AND expires_at <= now()
            """,
            professor_id,
        )
        deleted = 0
        for row in rows:
            await self.delete(UUID(str(row["lecture_id"])), professor_id)
            deleted += 1
        return DemoCleanupOut(deleted_lectures=deleted)
