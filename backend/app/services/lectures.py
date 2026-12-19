from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import asyncpg

from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.schemas.common import LectureStatus
from app.schemas.lectures import (
    ControlResponse,
    CourseOut,
    GroupOut,
    GroupRef,
    LectureCreate,
    LectureOut,
    PublicLecture,
)
from app.security import generate_join_code

VALID_TRANSITIONS: dict[str, dict[str, str]] = {
    "scheduled": {"start": "live"},
    "live": {"pause": "paused", "end": "ended"},
    "paused": {"resume": "live", "end": "ended"},
    "ended": {},
}


def elapsed_lecture_ms(lecture: dict[str, Any], now: datetime | None = None) -> int:
    """Active lecture time, excluding pauses, using only server timestamps."""

    started_at: datetime | None = lecture.get("started_at")
    if started_at is None:
        return 0
    now = now or datetime.now(UTC)
    if lecture.get("ended_at") is not None:
        end = lecture["ended_at"]
    elif lecture.get("paused_at") is not None:
        end = lecture["paused_at"]
    else:
        end = now
    paused_total = int(lecture.get("paused_total_ms") or 0)
    if lecture.get("paused_at") is not None and lecture.get("ended_at") is None:
        end = lecture["paused_at"]
    return max(0, int((end - started_at).total_seconds() * 1000) - paused_total)


def is_demo_expired(lecture: dict[str, Any], now: datetime | None = None) -> bool:
    if not lecture.get("is_demo"):
        return False
    expires_at = lecture.get("demo_expires_at")
    if expires_at is None:
        return False
    return bool(expires_at <= (now or datetime.now(UTC)))


def _join_url(settings: Settings, join_code: str) -> str:
    return f"{settings.app_base_url.rstrip('/')}/join/{join_code}"


class CourseService:
    def __init__(self, db: Database) -> None:
        self._db = db

    async def list_for_professor(self, professor_id: UUID) -> list[CourseOut]:
        rows = await self._db.fetch(
            "SELECT id, title, created_at FROM courses WHERE professor_id = $1 ORDER BY created_at",
            professor_id,
        )
        return [CourseOut(**row) for row in rows]

    async def create(self, professor_id: UUID, title: str) -> CourseOut:
        row = await self._db.fetchrow(
            """
            INSERT INTO courses (title, professor_id) VALUES ($1, $2)
            ON CONFLICT (professor_id, title) DO UPDATE SET title = EXCLUDED.title
            RETURNING id, title, created_at
            """,
            title.strip(),
            professor_id,
        )
        assert row is not None
        return CourseOut(**row)


MAX_REPLAY_WINDOW = timedelta(days=60)


class GroupService:
    """Group labels a professor attaches to lectures. No membership, no identities."""

    def __init__(self, db: Database) -> None:
        self._db = db

    async def list_for_professor(self, professor_id: UUID) -> list[GroupOut]:
        rows = await self._db.fetch(
            """
            SELECT g.id, g.label, g.created_at, count(lg.lecture_id)::int AS lecture_count
            FROM class_groups g
            LEFT JOIN lecture_groups lg ON lg.group_id = g.id
            WHERE g.professor_id = $1
            GROUP BY g.id
            ORDER BY g.label
            """,
            professor_id,
        )
        return [GroupOut(**row) for row in rows]

    async def create(self, professor_id: UUID, label: str) -> GroupOut:
        row = await self._db.fetchrow(
            """
            INSERT INTO class_groups (professor_id, label) VALUES ($1, $2)
            ON CONFLICT (professor_id, label) DO UPDATE SET label = EXCLUDED.label
            RETURNING id, label, created_at,
                (SELECT count(*)::int FROM lecture_groups WHERE group_id = class_groups.id)
                    AS lecture_count
            """,
            professor_id,
            label,
        )
        assert row is not None
        return GroupOut(**row)


class LectureService:
    def __init__(self, db: Database, settings: Settings) -> None:
        self._db = db
        self._settings = settings

    async def create(self, professor_id: UUID, body: LectureCreate) -> LectureOut:
        course = await self._db.fetchrow(
            "SELECT id FROM courses WHERE id = $1 AND professor_id = $2",
            body.course_id,
            professor_id,
        )
        if course is None:
            raise AppError(404, "NOT_FOUND", "Course not found.")
        group_ids = _unique(body.group_ids)
        await self._assert_groups_owned(professor_id, group_ids)
        replay_closes_at = body.replay_closes_at
        if replay_closes_at is not None:
            if replay_closes_at.tzinfo is None:
                raise AppError(
                    422, "VALIDATION_ERROR", "The review closing time needs a time zone."
                )
            now = datetime.now(UTC)
            if replay_closes_at <= now:
                raise AppError(
                    422, "VALIDATION_ERROR", "The review closing time must be in the future."
                )
            if replay_closes_at - now > MAX_REPLAY_WINDOW:
                raise AppError(
                    422,
                    "VALIDATION_ERROR",
                    "The review can stay open for at most 60 days.",
                )

        row: dict[str, Any] | None = None
        for _ in range(10):
            join_code = generate_join_code()
            try:
                async with self._db.transaction() as connection:
                    row = await connection.fetchrow(
                        """
                        INSERT INTO lectures
                            (course_id, professor_id, title, language, join_code,
                             replay_closes_at)
                        VALUES ($1, $2, $3, $4, $5, $6)
                        RETURNING *
                        """,
                        body.course_id,
                        professor_id,
                        body.title.strip(),
                        body.language,
                        join_code,
                        replay_closes_at,
                    )
                    assert row is not None
                    await _link_groups(connection, row["id"], group_ids)
                break
            except asyncpg.UniqueViolationError:
                continue
        else:
            raise AppError(503, "SERVICE_UNAVAILABLE", "Could not allocate a unique join code.")
        assert row is not None
        groups = await self.groups_for(row["id"])
        return self._to_out(row, course_title=None, groups=groups)

    async def set_groups(
        self, lecture_id: UUID, professor_id: UUID, group_ids: Sequence[UUID]
    ) -> LectureOut:
        ids = _unique(group_ids)
        await self._assert_groups_owned(professor_id, ids)
        async with self._db.transaction() as connection:
            row = await connection.fetchrow(
                "SELECT status FROM lectures WHERE id = $1 AND professor_id = $2 FOR UPDATE",
                lecture_id,
                professor_id,
            )
            if row is None:
                raise AppError(404, "NOT_FOUND", "Lecture not found.")
            if row["status"] != "scheduled":
                raise AppError(
                    409,
                    "GROUPS_LOCKED",
                    "Groups can only change before the lecture starts.",
                )
            await connection.execute("DELETE FROM lecture_groups WHERE lecture_id = $1", lecture_id)
            await _link_groups(connection, lecture_id, ids)
        return await self.get_owned_out(lecture_id, professor_id)

    async def groups_for(self, lecture_id: UUID) -> list[GroupRef]:
        grouped = await self._groups_for_many([lecture_id])
        return grouped.get(lecture_id, [])

    async def _groups_for_many(self, lecture_ids: Sequence[UUID]) -> dict[UUID, list[GroupRef]]:
        if not lecture_ids:
            return {}
        rows = await self._db.fetch(
            """
            SELECT lg.lecture_id, g.id, g.label
            FROM lecture_groups lg JOIN class_groups g ON g.id = lg.group_id
            WHERE lg.lecture_id = ANY($1::uuid[])
            ORDER BY lg.lecture_id, lg.position, g.label
            """,
            list(lecture_ids),
        )
        grouped: dict[UUID, list[GroupRef]] = {}
        for row in rows:
            grouped.setdefault(row["lecture_id"], []).append(
                GroupRef(id=row["id"], label=row["label"])
            )
        return grouped

    async def _assert_groups_owned(self, professor_id: UUID, group_ids: Sequence[UUID]) -> None:
        if not group_ids:
            return
        owned = await self._db.fetchval(
            "SELECT count(*) FROM class_groups WHERE professor_id = $1 AND id = ANY($2::uuid[])",
            professor_id,
            list(group_ids),
        )
        if int(owned or 0) != len(group_ids):
            raise AppError(404, "NOT_FOUND", "Group not found.")

    async def list_for_professor(self, professor_id: UUID, limit: int = 50) -> list[LectureOut]:
        rows = await self._db.fetch(
            """
            SELECT l.*, c.title AS course_title
            FROM lectures l JOIN courses c ON c.id = l.course_id
            WHERE l.professor_id = $1
            ORDER BY l.created_at DESC
            LIMIT $2
            """,
            professor_id,
            limit,
        )
        grouped = await self._groups_for_many([row["id"] for row in rows])
        return [
            self._to_out(row, course_title=row["course_title"], groups=grouped.get(row["id"], []))
            for row in rows
        ]

    async def get_by_id(self, lecture_id: UUID) -> dict[str, Any]:
        row = await self._db.fetchrow(
            """
            SELECT l.*, c.title AS course_title, s.expires_at AS demo_expires_at
            FROM lectures l JOIN courses c ON c.id = l.course_id
            LEFT JOIN demo_sessions s ON s.lecture_id = l.id
            WHERE l.id = $1
            """,
            lecture_id,
        )
        if row is None:
            raise AppError(404, "NOT_FOUND", "Lecture not found.")
        return row

    async def get_owned(self, lecture_id: UUID, professor_id: UUID) -> dict[str, Any]:
        row = await self._db.fetchrow(
            """
            SELECT l.*, c.title AS course_title, s.expires_at AS demo_expires_at
            FROM lectures l JOIN courses c ON c.id = l.course_id
            LEFT JOIN demo_sessions s ON s.lecture_id = l.id
            WHERE l.id = $1 AND l.professor_id = $2
            """,
            lecture_id,
            professor_id,
        )
        if row is None:
            raise AppError(404, "NOT_FOUND", "Lecture not found.")
        return row

    async def get_owned_out(self, lecture_id: UUID, professor_id: UUID) -> LectureOut:
        row = await self.get_owned(lecture_id, professor_id)
        groups = await self.groups_for(row["id"])
        return self._to_out(row, course_title=row.get("course_title"), groups=groups)

    async def delete(self, lecture_id: UUID, professor_id: UUID) -> None:
        """Permanently delete a finished lecture; dependent rows cascade in PostgreSQL."""
        lecture = await self.get_owned(lecture_id, professor_id)
        if lecture["status"] != "ended":
            raise AppError(409, "LECTURE_NOT_ENDED", "Only a finished lecture can be deleted.")
        # Uploaded originals are swept later by the materials worker's orphan purge.
        await self._db.execute(
            "DELETE FROM lectures WHERE id = $1 AND professor_id = $2 AND status = 'ended'",
            lecture_id,
            professor_id,
        )

    async def exists(self, lecture_id: UUID) -> bool:
        return bool(
            await self._db.fetchval(
                "SELECT EXISTS (SELECT 1 FROM lectures WHERE id = $1)", lecture_id
            )
        )

    async def get_by_join_code(self, join_code: str) -> dict[str, Any]:
        row = await self._db.fetchrow(
            """
            SELECT l.*, c.title AS course_title, s.expires_at AS demo_expires_at
            FROM lectures l JOIN courses c ON c.id = l.course_id
            LEFT JOIN demo_sessions s ON s.lecture_id = l.id
            WHERE l.join_code = $1
            """,
            join_code,
        )
        if row is None:
            raise AppError(404, "NOT_FOUND", "Join code not found. Ask your professor to check it.")
        return row

    async def control(self, lecture_id: UUID, professor_id: UUID, action: str) -> dict[str, Any]:
        async with self._db.transaction() as connection:
            row = await connection.fetchrow(
                "SELECT * FROM lectures WHERE id = $1 AND professor_id = $2 FOR UPDATE",
                lecture_id,
                professor_id,
            )
            if row is None:
                raise AppError(404, "NOT_FOUND", "Lecture not found.")
            lecture = dict(row)
            now = datetime.now(UTC)
            if lecture["is_demo"]:
                expires_at = await connection.fetchval(
                    "SELECT expires_at FROM demo_sessions WHERE lecture_id = $1",
                    lecture_id,
                )
                if expires_at is not None and expires_at <= now:
                    raise AppError(410, "DEMO_EXPIRED", "This demo session has expired.")
            status = str(lecture["status"])
            next_status = VALID_TRANSITIONS.get(status, {}).get(action)
            if next_status is None:
                raise AppError(
                    409,
                    "INVALID_TRANSITION",
                    f"Cannot {action} a lecture that is {status}.",
                )
            started_at = lecture["started_at"]
            ended_at = lecture["ended_at"]
            paused_at = lecture["paused_at"]
            paused_total_ms = int(lecture["paused_total_ms"] or 0)
            if action == "start":
                started_at = now
            elif action == "pause":
                paused_at = now
            elif action == "resume":
                if paused_at is not None:
                    paused_total_ms += max(0, int((now - paused_at).total_seconds() * 1000))
                paused_at = None
            elif action == "end":
                if paused_at is not None:
                    paused_total_ms += max(0, int((now - paused_at).total_seconds() * 1000))
                paused_at = None
                ended_at = now
            updated = await connection.fetchrow(
                """
                UPDATE lectures
                SET status = $2, started_at = $3, ended_at = $4, paused_at = $5,
                    paused_total_ms = $6, updated_at = now()
                WHERE id = $1
                RETURNING *
                """,
                lecture_id,
                next_status,
                started_at,
                ended_at,
                paused_at,
                paused_total_ms,
            )
            assert updated is not None
            return dict(updated)

    async def public_lecture(self, lecture: dict[str, Any]) -> PublicLecture:
        return PublicLecture(
            id=lecture["id"],
            title=lecture["title"],
            status=lecture["status"],
            language=lecture["language"],
            course_title=lecture.get("course_title"),
            groups=await self.groups_for(lecture["id"]),
        )

    def _to_out(
        self,
        row: dict[str, Any],
        course_title: str | None,
        groups: list[GroupRef] | None = None,
    ) -> LectureOut:
        return LectureOut(
            lecture_id=row["id"],
            course_id=row["course_id"],
            course_title=course_title,
            title=row["title"],
            language=row["language"],
            status=row["status"],
            join_code=row["join_code"],
            join_url=_join_url(self._settings, row["join_code"]),
            started_at=row["started_at"],
            ended_at=row["ended_at"],
            offset_ms=elapsed_lecture_ms(row),
            accepted_signals=int(row["accepted_signals"]),
            unique_participants=row["unique_participants"],
            created_at=row["created_at"],
            groups=groups or [],
            replay_closes_at=row.get("replay_closes_at"),
        )


def _unique(ids: Sequence[UUID]) -> list[UUID]:
    seen: list[UUID] = []
    for value in ids:
        if value not in seen:
            seen.append(value)
    return seen


async def _link_groups(connection: Any, lecture_id: UUID, group_ids: Sequence[UUID]) -> None:
    for position, group_id in enumerate(group_ids):
        await connection.execute(
            """
            INSERT INTO lecture_groups (lecture_id, group_id, position)
            VALUES ($1, $2, $3)
            """,
            lecture_id,
            group_id,
            position,
        )


def control_response(lecture: dict[str, Any]) -> ControlResponse:
    return ControlResponse(
        lecture_id=lecture["id"],
        status=lecture["status"],
        started_at=lecture["started_at"],
        ended_at=lecture["ended_at"],
        offset_ms=elapsed_lecture_ms(lecture),
    )


def assert_joinable(lecture: dict[str, Any]) -> None:
    if is_demo_expired(lecture):
        raise AppError(410, "DEMO_EXPIRED", "This demo session has expired.")
    status = str(lecture["status"])
    if status == "ended":
        raise AppError(
            409,
            "LECTURE_NOT_LIVE",
            "This lecture has ended. Ask your professor for a new join code.",
        )


StatusLiteral = LectureStatus
