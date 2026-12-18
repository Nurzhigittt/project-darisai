from __future__ import annotations

from fastapi import APIRouter, status

from app.api.deps import ContextDep, ProfessorDep
from app.schemas.lectures import GroupCreate, GroupOut

router = APIRouter(tags=["groups"])


@router.get("/groups", response_model=list[GroupOut])
async def list_groups(ctx: ContextDep, professor: ProfessorDep) -> list[GroupOut]:
    return await ctx.groups.list_for_professor(professor.professor_id)


@router.post("/groups", response_model=GroupOut, status_code=status.HTTP_201_CREATED)
async def create_group(body: GroupCreate, ctx: ContextDep, professor: ProfessorDep) -> GroupOut:
    return await ctx.groups.create(professor.professor_id, body.label)
