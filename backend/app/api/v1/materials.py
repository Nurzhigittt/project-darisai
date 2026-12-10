from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, File, Form, Response, UploadFile, status

from app.api.deps import ContextDep, ProfessorDep
from app.schemas.materials import MaterialListOut, MaterialOut, RetryRequest

router = APIRouter(tags=["materials"])

_CHUNK_BYTES = 64 * 1024


async def _chunks(upload: UploadFile) -> AsyncIterator[bytes]:
    """The upload as a stream of chunks; the file is never read whole."""
    while chunk := await upload.read(_CHUNK_BYTES):
        yield chunk


@router.post(
    "/lectures/{lecture_id}/materials",
    response_model=MaterialOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def upload_material(
    lecture_id: UUID,
    response: Response,
    ctx: ContextDep,
    professor: ProfessorDep,
    file: Annotated[UploadFile, File()],
    language: Annotated[str | None, Form()] = None,
    offset_ms: Annotated[int, Form()] = 0,
) -> MaterialOut:
    submission = await ctx.materials.submit(
        lecture_id=lecture_id,
        professor_id=professor.professor_id,
        chunks=_chunks(file),
        filename=file.filename,
        language=language,
        offset_ms=offset_ms,
    )
    if not submission.created:
        response.status_code = status.HTTP_200_OK
    return submission.material


@router.get("/lectures/{lecture_id}/materials", response_model=MaterialListOut)
async def list_materials(
    lecture_id: UUID, ctx: ContextDep, professor: ProfessorDep
) -> MaterialListOut:
    materials = await ctx.materials.list(
        lecture_id=lecture_id, professor_id=professor.professor_id
    )
    alive = await ctx.worker_heartbeat.alive()
    return MaterialListOut(materials=materials, worker="ok" if alive else "unavailable")


@router.get("/materials/{material_id}", response_model=MaterialOut)
async def get_material(material_id: UUID, ctx: ContextDep, professor: ProfessorDep) -> MaterialOut:
    return await ctx.materials.get(material_id=material_id, professor_id=professor.professor_id)


@router.post(
    "/materials/{material_id}/retry",
    response_model=MaterialOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def retry_material(
    material_id: UUID, body: RetryRequest, ctx: ContextDep, professor: ProfessorDep
) -> MaterialOut:
    return await ctx.materials.retry(
        material_id=material_id, professor_id=professor.professor_id, restart=body.restart
    )


@router.delete("/materials/{material_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_material(
    material_id: UUID, ctx: ContextDep, professor: ProfessorDep
) -> Response:
    await ctx.materials.delete(material_id=material_id, professor_id=professor.professor_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
