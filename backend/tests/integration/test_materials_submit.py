from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from pathlib import Path

import pytest
from app.config import Settings
from app.db import Database
from app.errors import AppError
from app.materials.service import Materials
from app.materials.types import Extractor
from app.observability import JsonFormatter

from tests.conftest import LectureRef, make_settings
from tests.support.materials import (
    FakeExtractor,
    chunks,
    insert_material,
    new_stack,
    pdf_fixture,
)

MakeLecture = Callable[..., Awaitable[LectureRef]]

pdf = pdf_fixture("lecture-ru-kk-en.pdf")


def files(directory: Path) -> list[Path]:
    return sorted(directory.glob("*.bin"))


async def test_submit_stores_the_file_and_creates_an_uploaded_material(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture(language="kk")
    result = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf),
        filename="../secret/Week 1\x00.pdf",
    )
    assert result.created is True
    material = result.material
    assert material.status == "uploaded"
    assert material.kind == "pdf"
    assert material.mime_type == "application/pdf"
    assert material.size_bytes == len(pdf)
    assert material.filename == "Week 1.pdf"
    assert material.language == "kk"
    assert material.original_available is True
    assert material.retrying is False
    assert len(files(stack.store_dir)) == 1


async def test_same_bytes_return_the_existing_material(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    args = {"lecture_id": lecture.id, "professor_id": lecture.professor_id, "filename": "a.pdf"}
    first = await stack.materials.submit(chunks=chunks(pdf), **args)  # type: ignore[arg-type]
    second = await stack.materials.submit(chunks=chunks(pdf), **args)  # type: ignore[arg-type]
    assert second.created is False
    assert second.material.id == first.material.id
    assert len(files(stack.store_dir)) == 1
    assert await db.fetchval("SELECT count(*) FROM materials") == 1


async def test_every_accepted_submission_logs_material_submitted(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # A resubmit of the same bytes (created=False) logs too: one event per accepted upload,
    # so the log also shows the resubmit that re-arms a failed material. A rejection logs none.
    caplog.set_level(logging.INFO, logger="daris.materials")
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    sentinel = "SENTINEL lecture notes.pdf"
    args = {"lecture_id": lecture.id, "professor_id": lecture.professor_id, "filename": sentinel}
    first = await stack.materials.submit(chunks=chunks(pdf), **args)  # type: ignore[arg-type]
    second = await stack.materials.submit(chunks=chunks(pdf), **args)  # type: ignore[arg-type]
    with pytest.raises(AppError):
        await stack.materials.submit(chunks=chunks(b""), **args)  # type: ignore[arg-type]
    assert (first.created, second.created) == (True, False)

    formatter = JsonFormatter()
    logged = [json.loads(formatter.format(record)) for record in caplog.records]
    submitted = [entry for entry in logged if entry.get("event") == "material_submitted"]
    expected = {
        "level": "INFO",
        "logger": "daris.materials",
        "message": "material submitted",
        "request_id": "-",
        "event": "material_submitted",
        "material_id": str(first.material.id),
    }
    assert [{k: v for k, v in entry.items() if k != "ts"} for entry in submitted] == [expected] * 2
    assert sentinel not in "\n".join(formatter.format(record) for record in caplog.records)


async def test_concurrent_identical_uploads_create_one_material(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    results = await asyncio.gather(
        *(
            stack.materials.submit(
                lecture_id=lecture.id,
                professor_id=lecture.professor_id,
                chunks=chunks(pdf, 4096),
                filename="a.pdf",
            )
            for _ in range(5)
        )
    )
    assert sum(1 for result in results if result.created) == 1
    assert len({result.material.id for result in results}) == 1
    assert len(files(stack.store_dir)) == 1
    assert await db.fetchval("SELECT count(*) FROM materials") == 1


async def test_other_professors_material_and_lecture_are_not_found(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    other = await make_lecture()
    created = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf),
        filename="a.pdf",
    )
    for call in (
        stack.materials.get(material_id=created.material.id, professor_id=other.professor_id),
        stack.materials.list(lecture_id=lecture.id, professor_id=other.professor_id),
        stack.materials.submit(
            lecture_id=lecture.id,
            professor_id=other.professor_id,
            chunks=chunks(pdf),
            filename="a.pdf",
        ),
    ):
        with pytest.raises(AppError) as caught:
            await call
        assert (caught.value.status_code, caught.value.code) == (404, "NOT_FOUND")
    assert len(files(stack.store_dir)) == 1


def wav() -> bytes:
    return b"RIFF" + (36).to_bytes(4, "little") + b"WAVEfmt " + bytes(64)


@pytest.mark.parametrize(
    ("data", "options", "status", "code"),
    [
        (b"just some text\n" * 20, {}, 415, "UNSUPPORTED_MATERIAL"),
        (b"", {}, 422, "MATERIAL_EMPTY"),
        (pdf + b"x" * 5000, {"cap": 4000}, 413, "MATERIAL_TOO_LARGE"),
        (pdf, {"pdf_cap": 1000, "registry_cap": 10_000_000}, 413, "MATERIAL_TOO_LARGE"),
        (pdf, {"offset_ms": 5}, 422, "INVALID_OFFSET"),
        (pdf, {"language": "de"}, 422, "UNSUPPORTED_LANGUAGE"),
        (wav(), {}, 415, "UNSUPPORTED_MATERIAL"),
    ],
    ids=["text", "empty", "too-large", "pdf-cap", "invalid-offset", "unsupported-language", "wav"],
)
async def test_rejections_store_nothing(
    db: Database,
    settings: Settings,
    tmp_path: Path,
    make_lecture: MakeLecture,
    data: bytes,
    options: dict[str, int | str],
    status: int,
    code: str,
) -> None:
    stack = new_stack(db, settings, tmp_path)
    cap = int(options.get("cap", 0))
    pdf_cap = int(options.get("pdf_cap", 0))
    registry_cap = int(options.get("registry_cap", 0))
    extractors: dict[str, Extractor] = {}
    if pdf_cap:
        extractors["pdf"] = FakeExtractor("pdf", max_bytes=pdf_cap)
        extractors["audio"] = FakeExtractor("audio", max_bytes=registry_cap)
    else:
        extractors["pdf"] = FakeExtractor("pdf", max_bytes=cap or 52_428_800)
    materials = Materials(
        db,
        settings,
        stack.store,
        extractors,  # type: ignore[arg-type]
        stack.lectures,
    )
    lecture = await make_lecture()
    with pytest.raises(AppError) as caught:
        await materials.submit(
            lecture_id=lecture.id,
            professor_id=lecture.professor_id,
            chunks=chunks(data),
            filename="a.pdf",
            language=str(options["language"]) if "language" in options else None,
            offset_ms=int(options.get("offset_ms", 0)),
        )
    assert (caught.value.status_code, caught.value.code) == (status, code)
    assert files(stack.store_dir) == []
    assert list(stack.store_dir.iterdir()) == []
    assert await db.fetchval("SELECT count(*) FROM materials") == 0


async def test_lecture_material_limit(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_max_per_lecture=2)
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    for index in range(2):
        await stack.materials.submit(
            lecture_id=lecture.id,
            professor_id=lecture.professor_id,
            chunks=chunks(pdf + b"\n%" + str(index).encode()),
            filename="a.pdf",
        )
    with pytest.raises(AppError) as caught:
        await stack.materials.submit(
            lecture_id=lecture.id,
            professor_id=lecture.professor_id,
            chunks=chunks(pdf + b"\n%third"),
            filename="a.pdf",
        )
    assert (caught.value.status_code, caught.value.code) == (409, "LECTURE_MATERIAL_LIMIT")
    assert len(files(stack.store_dir)) == 2


async def test_identical_bytes_at_the_material_limit_return_the_existing_material(
    db: Database, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    settings = make_settings(materials_max_per_lecture=2)
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    submitted = []
    for index in range(2):
        submitted.append(
            await stack.materials.submit(
                lecture_id=lecture.id,
                professor_id=lecture.professor_id,
                chunks=chunks(pdf + b"\n%" + str(index).encode()),
                filename="a.pdf",
            )
        )
    again = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf + b"\n%0"),
        filename="a.pdf",
    )
    assert again.created is False
    assert again.material.id == submitted[0].material.id
    assert len(files(stack.store_dir)) == 2
    assert await db.fetchval("SELECT count(*) FROM materials") == 2


async def test_resubmitting_a_failed_material_rearms_it_and_restores_the_original(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    import hashlib

    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    material_id = await insert_material(
        db,
        lecture_id=lecture.id,
        status="failed",
        sha256=hashlib.sha256(pdf).hexdigest(),
        storage_key=None,
        error_code="PDF_UNREADABLE",
        attempts=4,
        step="extract",
        checkpoint={"page": 3},
    )
    before = await db.fetchval("SELECT checkpoint FROM materials WHERE id = $1", material_id)
    result = await stack.materials.submit(
        lecture_id=lecture.id,
        professor_id=lecture.professor_id,
        chunks=chunks(pdf),
        filename="a.pdf",
    )
    assert result.created is False
    assert result.material.id == material_id
    assert result.material.status == "uploaded"
    assert result.material.error_code is None
    assert result.material.original_available is True
    row = await db.fetchrow("SELECT * FROM materials WHERE id = $1", material_id)
    assert row is not None
    assert row["attempts"] == 0
    assert row["step"] is None
    assert row["finished_at"] is None
    assert row["checkpoint"] == before
    assert len(files(stack.store_dir)) == 1


async def test_list_is_newest_first_and_scoped_to_the_lecture(
    db: Database, settings: Settings, tmp_path: Path, make_lecture: MakeLecture
) -> None:
    stack = new_stack(db, settings, tmp_path)
    lecture = await make_lecture()
    other = await make_lecture(professor_id=lecture.professor_id)
    ids = []
    for index in range(3):
        result = await stack.materials.submit(
            lecture_id=lecture.id,
            professor_id=lecture.professor_id,
            chunks=chunks(pdf + b"\n%" + str(index).encode()),
            filename=f"{index}.pdf",
        )
        ids.append(result.material.id)
    await stack.materials.submit(
        lecture_id=other.id,
        professor_id=other.professor_id,
        chunks=chunks(pdf),
        filename="other.pdf",
    )
    listed = await stack.materials.list(lecture_id=lecture.id, professor_id=lecture.professor_id)
    assert [item.id for item in listed] == list(reversed(ids))
