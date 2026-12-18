from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Request

from app.api.deps import ContextDep, client_ip
from app.schemas.lectures import LectureAvailability

router = APIRouter(tags=["student"])


@router.get(
    "/student/lectures/{lecture_id}/availability", response_model=LectureAvailability
)
async def lecture_availability(
    lecture_id: UUID, request: Request, ctx: ContextDep
) -> LectureAvailability:
    """Lets a device learn that a lecture it stored was deleted. No token, one lecture per call."""
    await ctx.rate_limiter.enforce_availability(client_ip(request))
    return LectureAvailability(
        lecture_id=lecture_id, available=await ctx.lectures.exists(lecture_id)
    )
