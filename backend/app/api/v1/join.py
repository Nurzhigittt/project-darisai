from __future__ import annotations

from fastapi import APIRouter, Request

from app.api.deps import ContextDep, client_ip
from app.errors import AppError
from app.schemas.lectures import JoinPreview, JoinRequest, JoinResponse
from app.security import normalize_join_code
from app.services.lectures import assert_joinable, elapsed_lecture_ms, is_demo_expired
from app.services.tokens import StudentTokenService

router = APIRouter(tags=["join"])


@router.get("/join/{join_code}/preview", response_model=JoinPreview)
async def preview_join(join_code: str, request: Request, ctx: ContextDep) -> JoinPreview:
    await ctx.rate_limiter.enforce_join(client_ip(request))
    normalized = normalize_join_code(join_code)
    lecture = await ctx.lectures.get_by_join_code(normalized)
    public = await ctx.lectures.public_lecture(lecture)
    expired = is_demo_expired(lecture)
    joinable = lecture["status"] != "ended" and not expired
    if expired:
        message = "This demo session has expired."
    elif joinable:
        message = "Ready to join anonymously."
    else:
        message = "This lecture has ended. Ask your professor for a new join code."
    return JoinPreview(
        lecture=public,
        joinable=joinable,
        message=message,
    )


@router.post("/join", response_model=JoinResponse)
async def join_lecture(body: JoinRequest, request: Request, ctx: ContextDep) -> JoinResponse:
    await ctx.rate_limiter.enforce_join(client_ip(request))
    lecture = await ctx.lectures.get_by_join_code(body.join_code)
    assert_joinable(lecture)
    groups = await ctx.lectures.groups_for(lecture["id"])
    group = None
    if body.group_id is not None:
        group = next((item for item in groups if item.id == body.group_id), None)
        if group is None:
            raise AppError(422, "GROUP_NOT_FOUND", "This group is not on the lecture.")
    elif len(groups) == 1:
        group = groups[0]
    elif len(groups) > 1:
        raise AppError(422, "GROUP_REQUIRED", "Choose your group to join this lecture.")
    signal, replay = await ctx.student_tokens.issue(
        lecture["id"],
        group_id=group.id if group else None,
        replay_closes_at=lecture.get("replay_closes_at"),
        session_epoch=int(lecture.get("session_epoch", 0)),
        not_after=lecture.get("demo_expires_at") if lecture.get("is_demo") else None,
    )
    signal_expiry, replay_expiry = StudentTokenService.expiries(signal, replay)
    public = await ctx.lectures.public_lecture(lecture)
    return JoinResponse(
        signal_token=signal.raw_token,
        replay_token=replay.raw_token,
        lecture=public,
        ws_url=ctx.settings.public_ws_url,
        offset_ms=elapsed_lecture_ms(lecture),
        signal_cooldown_ms=ctx.settings.signal_cooldown_ms,
        signal_token_expires_at=signal_expiry,
        replay_token_expires_at=replay_expiry,
        group=group,
    )


def _reject_ended() -> None:
    raise AppError(
        409,
        "LECTURE_NOT_LIVE",
        "This lecture has ended. Ask your professor for a new join code.",
    )
