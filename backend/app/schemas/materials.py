from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field

from app.materials.types import Kind, Language, Status, Step
from app.schemas.common import ApiModel


class MaterialProgress(ApiModel):
    unit: str
    done: int
    total: int


class MaterialWarningOut(ApiModel):
    code: str
    pages: list[int] = Field(default_factory=list)


class MaterialOut(ApiModel):
    id: UUID
    lecture_id: UUID
    kind: Kind
    status: Status
    step: Step | None
    filename: str
    mime_type: str
    size_bytes: int
    language: Language | None
    offset_ms: int
    duration_ms: int | None
    page_count: int | None
    fragment_count: int
    degraded: bool
    progress: MaterialProgress | None
    warnings: list[MaterialWarningOut]
    error_code: str | None
    retrying: bool
    original_available: bool
    created_at: datetime
    updated_at: datetime
    finished_at: datetime | None


class MaterialListOut(ApiModel):
    materials: list[MaterialOut]
    worker: Literal["ok", "unavailable"]


class RetryRequest(ApiModel):
    restart: bool = False
