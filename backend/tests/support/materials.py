from __future__ import annotations

import asyncio
import io
import secrets
import threading
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import ClassVar, cast
from uuid import UUID

from app.axiom.embeddings import FakeEmbeddingProvider
from app.config import Settings
from app.context import AppContext
from app.db import Database
from app.materials.indexer import Indexer
from app.materials.processor import Processor
from app.materials.service import Materials
from app.materials.store import OriginalStore
from app.materials.types import Extraction, ExtractionContext, Extractor, Kind, Probe
from app.materials.worker import MaterialWorker, WorkerHeartbeat
from app.redis_client import RedisClient
from app.services.concepts import ConceptCatalogService
from app.services.lectures import LectureService
from pydantic import JsonValue
from pypdf import PdfReader, PdfWriter

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"

# Worker timings for tests: a 1 s lease renewed every 0.1 s, and a 0.05 s queue poll.
LEASE_SECONDS = 1.0
HEARTBEAT_SECONDS = 0.1
POLL_SECONDS = 0.05


def fixture_path(name: str) -> Path:
    return FIXTURES / "pdf" / name


def pdf_fixture(name: str) -> bytes:
    return fixture_path(name).read_bytes()


def write_pdf(directory: Path, data: bytes) -> Path:
    path = directory / "upload.bin"
    path.write_bytes(data)
    return path


def blank_pdf(pages: int) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=200, height=200)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def encrypted_pdf(*, user_password: str = "", algorithm: str = "AES-256") -> bytes:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(pdf_fixture("lecture-ru-kk-en.pdf"))))
    writer.encrypt(user_password=user_password, owner_password="owner-secret", algorithm=algorithm)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def make_ctx(
    path: Path, *, checkpoint: dict[str, JsonValue] | None = None
) -> tuple[ExtractionContext, list[tuple[int, int, str]]]:
    calls: list[tuple[int, int, str]] = []

    async def progress(done: int, total: int, unit: str) -> None:
        calls.append((done, total, unit))

    async def put_checkpoint(key: str, value: JsonValue) -> None:
        return None

    ctx = ExtractionContext(
        path=path,
        language=None,
        offset_ms=0,
        checkpoint=checkpoint or {},
        put_checkpoint=put_checkpoint,
        progress=progress,
        cancelled=threading.Event(),
    )
    return ctx, calls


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
        "checkpoint": checkpoint or {},
    }
    values.update(columns)
    names = list(values)
    placeholders = ", ".join(
        f"${index}::jsonb" if name in {"checkpoint", "progress", "warnings"} else f"${index}"
        for index, name in enumerate(names, start=1)
    )
    # The connection's jsonb codec encodes Python values; never pre-encode them.
    arguments = list(values.values())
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

    vector = (
        "[" + ",".join(str(value) for value in embedding) + "]" if embedding is not None else None
    )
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


async def chunks(data: bytes, size: int = 65536) -> AsyncIterator[bytes]:
    for start in range(0, len(data), size):
        yield data[start : start + size]


class FakeExtractor:
    """Scriptable extractor: each `extract` call consumes the next script entry."""

    kind: ClassVar[Kind] = "pdf"

    def __init__(
        self,
        kind: Kind = "pdf",
        max_bytes: int = 52_428_800,
        probe: Probe | None = None,
        script: Sequence[Extraction | BaseException] = (),
    ) -> None:
        self.kind = kind  # type: ignore[misc]
        self.max_bytes = max_bytes
        self._probe = probe if probe is not None else Probe(page_count=1)
        self.script = list(script)
        self.probe_calls = 0
        self.extract_calls = 0
        self.started = asyncio.Event()
        self.release: asyncio.Event | None = None

    async def probe(self, ctx: ExtractionContext) -> Probe:
        self.probe_calls += 1
        return self._probe

    async def extract(self, ctx: ExtractionContext) -> Extraction:
        self.extract_calls += 1
        self.started.set()
        if self.release is not None:
            await self.release.wait()
        entry = self.script.pop(0)
        if isinstance(entry, BaseException):
            raise entry
        return entry


@dataclass(frozen=True)
class Stack:
    materials: Materials
    store: OriginalStore
    store_dir: Path
    lectures: LectureService
    embeddings: FakeEmbeddingProvider
    indexer: Indexer
    processor: Processor
    worker: MaterialWorker
    heartbeat: WorkerHeartbeat | None


def new_worker(
    db: Database,
    settings: Settings,
    processor: Processor,
    *,
    heartbeat: WorkerHeartbeat | None = None,
    heartbeat_seconds: float = HEARTBEAT_SECONDS,
    poll_seconds: float = POLL_SECONDS,
) -> MaterialWorker:
    return MaterialWorker(
        db=db,
        settings=settings,
        processor=processor,
        heartbeat=heartbeat,
        lease_seconds=LEASE_SECONDS,
        heartbeat_seconds=heartbeat_seconds,
        poll_seconds=poll_seconds,
    )


def new_stack(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    extractor: Extractor | None = None,
    embeddings: FakeEmbeddingProvider | None = None,
    concepts: ConceptCatalogService | None = None,
    redis: RedisClient | None = None,
) -> Stack:
    """The materials pipeline over `db`; the worker beats into `redis` when one is given."""
    store_dir = tmp_path / "originals"
    store = OriginalStore(store_dir)
    lectures = LectureService(db, settings)
    chosen = extractor or FakeExtractor(max_bytes=settings.materials_pdf_max_bytes)
    extractors = {chosen.kind: chosen}
    materials = Materials(db, settings, store, extractors, lectures)
    chosen_embeddings = embeddings or FakeEmbeddingProvider()
    indexer = Indexer(db, chosen_embeddings)
    processor = Processor(
        db=db,
        settings=settings,
        store=store,
        extractors=extractors,
        indexer=indexer,
        concepts=concepts,
    )
    heartbeat = WorkerHeartbeat(redis) if redis is not None else None
    worker = new_worker(db, settings, processor, heartbeat=heartbeat)
    return Stack(
        materials,
        store,
        store_dir,
        lectures,
        chosen_embeddings,
        indexer,
        processor,
        worker,
        heartbeat,
    )


def install_extractor(ctx: AppContext, extractor: Extractor) -> None:
    """Swap the extractor the running app's service and worker share (a real seam)."""
    shared = cast(dict[Kind, Extractor], ctx.materials._extractors)
    shared[extractor.kind] = extractor


def fast_worker(ctx: AppContext) -> MaterialWorker:
    """A worker over the app's own processor with test timings, so a lost lease shows fast."""
    return new_worker(
        ctx.db,
        ctx.settings,
        ctx.materials_worker._processor,
        heartbeat=ctx.worker_heartbeat,
    )
