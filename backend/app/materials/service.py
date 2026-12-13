"""The Materials facade: submit, read and list uploaded course materials."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Mapping
from dataclasses import dataclass
from typing import Any, NamedTuple, get_args
from uuid import UUID

from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.materials.sniff import sanitize_filename, sniff
from app.materials.store import OriginalStore, StoredFile, UploadTooLarge
from app.materials.types import Extractor, Kind, Language
from app.schemas.materials import MaterialOut, MaterialProgress, MaterialWarningOut
from app.services.lectures import LectureService

logger = logging.getLogger("daris.materials")

ORPHAN_AGE_SECONDS = 3600
_LANGUAGES: tuple[str, ...] = get_args(Language)
MaterialList = list[MaterialOut]  # `list` is shadowed by the method inside the class


# The columns that put a material back on the queue; shared by re-upload and retry.
_REARM = """status = 'uploaded', step = NULL, error_code = NULL, attempts = 0,
                    run_after = now(), finished_at = NULL"""


class Submission(NamedTuple):
    material: MaterialOut
    created: bool


@dataclass(frozen=True)
class PurgeResult:
    originals: int
    orphans: int
    expired_materials: int


def _view(row: Mapping[str, Any]) -> MaterialOut:
    progress = row["progress"]
    return MaterialOut(
        id=row["id"],
        lecture_id=row["lecture_id"],
        kind=row["kind"],
        status=row["status"],
        step=row["step"],
        filename=row["original_filename"],
        mime_type=row["mime_type"],
        size_bytes=row["size_bytes"],
        language=row["language"],
        offset_ms=row["offset_ms"],
        duration_ms=row["duration_ms"],
        page_count=row["page_count"],
        fragment_count=row["fragment_count"],
        degraded=row["degraded"],
        progress=MaterialProgress(**progress) if progress else None,
        warnings=[MaterialWarningOut(**item) for item in row["warnings"]],
        error_code=row["error_code"],
        retrying=row["status"] == "processing" and row["error_code"] is not None,
        original_available=row["storage_key"] is not None,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        finished_at=row["finished_at"],
    )


def _limit_error() -> AppError:
    return AppError(409, "LECTURE_MATERIAL_LIMIT", "This lecture has reached its material limit.")


class Materials:
    def __init__(
        self,
        db: Database,
        settings: Settings,
        store: OriginalStore,
        extractors: Mapping[Kind, Extractor],
        lectures: LectureService,
    ) -> None:
        if not extractors:
            raise ValueError("at least one extractor is required")
        self._db = db
        self._settings = settings
        self._store = store
        self._extractors = extractors
        self._lectures = lectures

    @property
    def max_upload_bytes(self) -> int:
        return max(extractor.max_bytes for extractor in self._extractors.values())

    async def submit(
        self,
        *,
        lecture_id: UUID,
        professor_id: UUID,
        chunks: AsyncIterator[bytes],
        filename: str | None,
        language: str | None = None,
        offset_ms: int = 0,
    ) -> Submission:
        try:
            lecture = await self._lectures.get_owned(lecture_id, professor_id)
            if offset_ms < 0:
                raise AppError(422, "INVALID_OFFSET", "offset_ms must not be negative.")
            if language is not None and language not in _LANGUAGES:
                raise AppError(422, "UNSUPPORTED_LANGUAGE", "Unsupported language.")
            resolved = language or lecture["language"]
            try:
                stored = await self._store.write(chunks, max_bytes=self.max_upload_bytes)
            except UploadTooLarge:
                raise AppError(413, "MATERIAL_TOO_LARGE", "The file is too large.") from None
        finally:
            aclose = getattr(chunks, "aclose", None)
            if aclose is not None:
                await aclose()
        try:
            kind, mime_type = self._classify(stored, offset_ms)
            submission = await self._persist(
                stored,
                lecture_id=lecture_id,
                kind=kind,
                mime_type=mime_type,
                filename=sanitize_filename(filename),
                language=resolved,
                offset_ms=offset_ms,
            )
        except BaseException:
            self._store.delete(stored.key)
            raise
        # Every accepted upload, a resubmit of the same bytes too (created=False).
        logger.info(
            "material submitted",
            extra={"event": "material_submitted", "material_id": str(submission.material.id)},
        )
        return submission

    def _classify(self, stored: StoredFile, offset_ms: int) -> tuple[Kind, str]:
        if stored.size_bytes == 0:
            raise AppError(422, "MATERIAL_EMPTY", "The file is empty.")
        sniffed = sniff(stored.head)
        extractor = self._extractors.get(sniffed.kind) if sniffed is not None else None
        if sniffed is None or extractor is None:
            raise AppError(415, "UNSUPPORTED_MATERIAL", "This file type is not supported.")
        if stored.size_bytes > extractor.max_bytes:
            raise AppError(413, "MATERIAL_TOO_LARGE", "The file is too large.")
        if offset_ms != 0 and sniffed.kind != "audio":
            raise AppError(422, "INVALID_OFFSET", "offset_ms applies to audio only.")
        return sniffed.kind, sniffed.mime_type

    async def _persist(
        self,
        stored: StoredFile,
        *,
        lecture_id: UUID,
        kind: Kind,
        mime_type: str,
        filename: str,
        language: str,
        offset_ms: int,
    ) -> Submission:
        stale_key: str | None = None
        async with self._db.transaction() as connection:
            await connection.execute(
                "SELECT pg_advisory_xact_lock(hashtext($1::text))", str(lecture_id)
            )
            existing = await connection.fetchrow(
                "SELECT * FROM materials WHERE lecture_id = $1 AND sha256 = $2",
                lecture_id,
                stored.sha256,
            )
            if existing is None:
                count = await connection.fetchval(
                    "SELECT count(*) FROM materials WHERE lecture_id = $1", lecture_id
                )
                if count >= self._settings.materials_max_per_lecture:
                    raise _limit_error()
                row = await connection.fetchrow(
                    """
                    INSERT INTO materials
                        (lecture_id, kind, original_filename, mime_type, size_bytes, sha256,
                         language, offset_ms, storage_key)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                    ON CONFLICT (lecture_id, sha256) DO NOTHING
                    RETURNING *
                    """,
                    lecture_id,
                    kind,
                    filename,
                    mime_type,
                    stored.size_bytes,
                    stored.sha256,
                    language,
                    offset_ms,
                    stored.key,
                )
                if row is not None:
                    return Submission(_view(row), True)
                existing = await connection.fetchrow(
                    "SELECT * FROM materials WHERE lecture_id = $1 AND sha256 = $2",
                    lecture_id,
                    stored.sha256,
                )
            assert existing is not None
            if existing["status"] != "failed":
                self._store.delete(stored.key)
                return Submission(_view(existing), False)
            stale_key = existing["storage_key"]
            row = await connection.fetchrow(
                f"""
                UPDATE materials
                SET {_REARM}, storage_key = $2,
                    original_purged_at = NULL, updated_at = now()
                WHERE id = $1
                RETURNING *
                """,  # noqa: S608

                existing["id"],
                stored.key,
            )
        assert row is not None
        if stale_key is not None:
            self._store.delete(stale_key)
        return Submission(_view(row), False)

    async def get(self, *, material_id: UUID, professor_id: UUID) -> MaterialOut:
        row = await self._db.fetchrow(
            """
            SELECT m.* FROM materials m JOIN lectures l ON l.id = m.lecture_id
            WHERE m.id = $1 AND l.professor_id = $2
            """,
            material_id,
            professor_id,
        )
        if row is None:
            raise AppError(404, "NOT_FOUND", "Material not found.")
        return _view(row)

    async def list(self, *, lecture_id: UUID, professor_id: UUID) -> MaterialList:
        await self._lectures.get_owned(lecture_id, professor_id)
        rows = await self._db.fetch(
            "SELECT * FROM materials WHERE lecture_id = $1 ORDER BY created_at DESC, id DESC",
            lecture_id,
        )
        return [_view(row) for row in rows]

    async def retry(
        self, *, material_id: UUID, professor_id: UUID, restart: bool = False
    ) -> MaterialOut:
        """Put a failed (or, with `restart`, completed) material back on the queue.

        The row is locked while it is checked and reset, so the worker cannot interleave.
        A restart drops the checkpoint but keeps the fragments until new ones replace them.
        """
        async with self._db.transaction() as connection:
            row = await connection.fetchrow(
                """
                SELECT m.status, m.storage_key FROM materials m
                JOIN lectures l ON l.id = m.lecture_id
                WHERE m.id = $1 AND l.professor_id = $2
                FOR UPDATE OF m
                """,
                material_id,
                professor_id,
            )
            if row is None:
                raise AppError(404, "NOT_FOUND", "Material not found.")
            if row["status"] != "failed" and not (restart and row["status"] == "completed"):
                raise AppError(
                    409, "MATERIAL_NOT_RETRYABLE", "This material cannot be retried right now."
                )
            if row["storage_key"] is None:
                raise AppError(409, "ORIGINAL_PURGED", "The original file is no longer stored.")
            updated = await connection.fetchrow(
                f"""
                UPDATE materials
                SET {_REARM}, updated_at = now(),
                    checkpoint = CASE WHEN $2 THEN '{{}}'::jsonb ELSE checkpoint END
                WHERE id = $1
                RETURNING *
                """,  # noqa: S608
                material_id,
                restart,
            )
        assert updated is not None
        return _view(updated)

    async def delete(self, *, material_id: UUID, professor_id: UUID) -> None:
        async with self._db.transaction() as connection:
            row = await connection.fetchrow(
                """
                DELETE FROM materials m USING lectures l
                WHERE m.id = $1 AND m.lecture_id = l.id AND l.professor_id = $2
                RETURNING m.storage_key
                """,
                material_id,
                professor_id,
            )
        if row is None:
            raise AppError(404, "NOT_FOUND", "Material not found.")
        if row["storage_key"] is not None:
            self._store.delete(row["storage_key"])
        logger.info(
            "material deleted",
            extra={"event": "material_deleted", "material_id": str(material_id)},
        )

    async def purge_expired(self) -> PurgeResult:
        """Apply the retention policy: purge originals, expire materials, sweep orphans."""
        settings = self._settings
        purged = await self._db.fetch(
            """
            UPDATE materials m
            SET storage_key = NULL, original_purged_at = now(), updated_at = now()
            FROM (SELECT id, storage_key FROM materials
                  WHERE storage_key IS NOT NULL
                    AND ((status = 'completed'
                          AND finished_at < now() - make_interval(hours => $1))
                      OR (status = 'failed'
                          AND finished_at < now() - make_interval(hours => $2)))
                  FOR UPDATE) old
            WHERE m.id = old.id
            RETURNING old.storage_key
            """,
            settings.materials_original_retention_hours,
            settings.materials_failed_retention_hours,
        )
        for row in purged:
            self._store.delete(row["storage_key"])
        expired: list[str | None] = []
        if settings.materials_fragment_retention_days > 0:
            rows = await self._db.fetch(
                """
                DELETE FROM materials
                WHERE created_at < now() - make_interval(days => $1)
                RETURNING storage_key
                """,
                settings.materials_fragment_retention_days,
            )
            expired = [row["storage_key"] for row in rows]
            for key in expired:
                if key is not None:
                    self._store.delete(key)
        known = {
            row["storage_key"]
            for row in await self._db.fetch(
                "SELECT storage_key FROM materials WHERE storage_key IS NOT NULL"
            )
        }
        orphans = await asyncio.to_thread(
            self._store.sweep_orphans, known, older_than_seconds=ORPHAN_AGE_SECONDS
        )
        result = PurgeResult(len(purged), len(orphans), len(expired))
        logger.info("materials purged", extra={"event": "materials_purged"})
        return result
