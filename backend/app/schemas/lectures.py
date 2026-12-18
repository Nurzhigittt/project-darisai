from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.schemas.common import ApiModel, Language, LectureStatus
from app.security import normalize_join_code

ControlAction = Literal["start", "pause", "resume", "end"]


class CourseCreate(ApiModel):
    title: str = Field(min_length=2, max_length=160)


class CourseOut(ApiModel):
    id: UUID
    title: str
    created_at: datetime


class GroupCreate(ApiModel):
    label: str = Field(min_length=1, max_length=40)

    @field_validator("label")
    @classmethod
    def strip_label(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Group label cannot be blank.")
        return value


class GroupRef(ApiModel):
    id: UUID
    label: str


class GroupOut(ApiModel):
    id: UUID
    label: str
    lecture_count: int
    created_at: datetime


class LectureGroupsUpdate(ApiModel):
    group_ids: list[UUID] = Field(default_factory=list, max_length=12)


class LectureCreate(ApiModel):
    course_id: UUID
    title: str = Field(min_length=2, max_length=200)
    language: Language = "en"
    group_ids: list[UUID] = Field(default_factory=list, max_length=12)
    replay_closes_at: datetime | None = None


class LectureOut(ApiModel):
    lecture_id: UUID
    course_id: UUID
    course_title: str | None = None
    title: str
    language: Language
    status: LectureStatus
    join_code: str
    join_url: str
    started_at: datetime | None
    ended_at: datetime | None
    offset_ms: int
    accepted_signals: int
    unique_participants: int | None
    created_at: datetime
    groups: list[GroupRef] = Field(default_factory=list)
    replay_closes_at: datetime | None = None


class ControlRequest(ApiModel):
    action: ControlAction


class ControlResponse(ApiModel):
    lecture_id: UUID
    status: LectureStatus
    started_at: datetime | None
    ended_at: datetime | None
    offset_ms: int


class PublicLecture(ApiModel):
    id: UUID
    title: str
    status: LectureStatus
    language: Language
    course_title: str | None = None
    groups: list[GroupRef] = Field(default_factory=list)


class LectureAvailability(ApiModel):
    lecture_id: UUID
    available: bool


class JoinRequest(ApiModel):
    join_code: str = Field(min_length=4, max_length=12)
    group_id: UUID | None = None

    @field_validator("join_code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        return normalize_join_code(value)


class JoinPreview(ApiModel):
    lecture: PublicLecture
    joinable: bool
    message: str


class JoinResponse(ApiModel):
    signal_token: str
    replay_token: str
    token_type: str = "temporary"
    lecture: PublicLecture
    ws_url: str
    offset_ms: int
    signal_cooldown_ms: int
    signal_token_expires_at: datetime
    replay_token_expires_at: datetime
    group: GroupRef | None = None


class HeatmapBucket(ApiModel):
    minute: int
    minute_start_ms: int
    signals: int
    unique: int
    intensity: float
    unique_semantics: str = (
        "Distinct temporary participants observed in this minute; never the sum of "
        "per-bucket unique counts."
    )


class ClusterOut(ApiModel):
    cluster_id: UUID
    start_ms: int
    end_ms: int | None
    peak_intensity: float
    unique_tokens: int


class HeatmapResponse(ApiModel):
    lecture_id: UUID
    bucket_ms: Literal[60000] = 60000
    buckets: list[HeatmapBucket]
    clusters: list[ClusterOut]
    generated_at: datetime
    note: str = (
        "Signal counts are measured events. They are not a comprehension rate and "
        "low activity does not prove understanding."
    )


class GroupSummary(ApiModel):
    group_id: UUID
    label: str
    accepted_signals: int | None
    unique_participants: int | None
    note: str = (
        "Counts are hidden for a group with fewer than three participants so that a "
        "single student's activity cannot be singled out."
    )


class LectureSummary(ApiModel):
    lecture_id: UUID
    title: str
    course_id: UUID
    course_title: str | None = None
    status: LectureStatus
    language: Language
    duration_ms: int
    accepted_signals: int
    unique_participants: int | None
    peak_active_participants: int | None
    clusters: list[ClusterOut]
    timeline: list[HeatmapBucket]
    clarification_moments: list[ClusterOut]
    generated_at: datetime
    groups: list[GroupSummary] = Field(default_factory=list)
    interpretation_note: str = (
        "These are measured participation signals and detected time windows. They do "
        "not measure learning outcomes and cannot establish that everyone understood."
    )
