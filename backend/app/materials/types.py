"""Domain types of the materials pipeline."""

from __future__ import annotations

import threading
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import ClassVar, Literal, Protocol

from pydantic import JsonValue

Kind = Literal["audio", "pdf"]
Status = Literal["uploaded", "processing", "completed", "failed"]
Step = Literal["probe", "extract", "index", "finalize"]
Language = Literal["ru", "kk", "en"]

MAX_FRAGMENT_CHARS = 8000


@dataclass(frozen=True, slots=True)
class TimeRange:
    start_ms: int
    end_ms: int

    def __post_init__(self) -> None:
        if not 0 <= self.start_ms <= self.end_ms:
            raise ValueError("TimeRange requires 0 <= start_ms <= end_ms")


@dataclass(frozen=True, slots=True)
class Page:
    page: int

    def __post_init__(self) -> None:
        if self.page < 1:
            raise ValueError("Page must be >= 1")


@dataclass(frozen=True, slots=True)
class DraftFragment:
    text: str
    locator: TimeRange | Page

    def __post_init__(self) -> None:
        if not self.text.strip():
            raise ValueError("fragment text must not be blank")
        if len(self.text) > MAX_FRAGMENT_CHARS:
            raise ValueError(f"fragment text exceeds {MAX_FRAGMENT_CHARS} characters")
        if "\x00" in self.text:
            raise ValueError("fragment text must not contain NUL")


@dataclass(frozen=True, slots=True)
class Probe:
    duration_ms: int | None = None
    page_count: int | None = None


@dataclass(frozen=True, slots=True)
class MaterialWarning:
    code: str
    pages: tuple[int, ...] = ()

    def to_json(self) -> dict[str, JsonValue]:
        return {"code": self.code, "pages": list(self.pages)}


@dataclass(frozen=True, slots=True)
class Extraction:
    fragments: tuple[DraftFragment, ...]
    warnings: tuple[MaterialWarning, ...] = ()


class TransientError(Exception):
    """A failure worth retrying with backoff."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class PermanentError(Exception):
    """A failure that retrying cannot fix."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class LeaseLost(Exception):
    """The worker no longer owns the material's lease."""


@dataclass
class ExtractionContext:
    path: Path
    language: Language | None
    offset_ms: int
    checkpoint: Mapping[str, JsonValue]  # snapshot taken at claim time
    put_checkpoint: Callable[[str, JsonValue], Awaitable[None]]
    progress: Callable[[int, int, str], Awaitable[None]]  # (done, total, unit); resets stall timer
    cancelled: threading.Event


class Extractor(Protocol):
    kind: ClassVar[Kind]
    max_bytes: int

    async def probe(self, ctx: ExtractionContext) -> Probe: ...

    async def extract(self, ctx: ExtractionContext) -> Extraction: ...
