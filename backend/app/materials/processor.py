"""One claimed material from start to finish: probe → extract → index → finalize.

Hides the step order, checkpoint resume, the classification of failures into retries and
permanent failures, and the stall guard around extractor calls.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import threading
import time
from collections.abc import AsyncIterator, Coroutine, Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import JsonValue

from app.config import Settings
from app.db import Database
from app.materials.claim import Claim
from app.materials.indexer import Indexer
from app.materials.store import OriginalStore
from app.materials.types import (
    Extraction,
    ExtractionContext,
    Extractor,
    Kind,
    LeaseLost,
    PermanentError,
    Step,
    TransientError,
)
from app.observability import MATERIAL_STEP_SECONDS, MATERIALS_TOTAL
from app.services.concepts import ConceptCatalogService

logger = logging.getLogger("daris.materials")

MAX_RETRY_DELAY_SECONDS = 1800
_MAX_WATCHDOG_INTERVAL_SECONDS = 5.0


class _StallGuard:
    """A monotonic no-progress timer: extractor callbacks reset it, the watchdog reads it."""

    def __init__(self, stall_seconds: float) -> None:
        self._stall_seconds = stall_seconds
        self._interval = min(stall_seconds / 4, _MAX_WATCHDOG_INTERVAL_SECONDS)
        self._last = time.monotonic()

    def reset(self) -> None:
        self._last = time.monotonic()

    async def stalled(self) -> None:
        """Return once nothing has reset the timer for the whole stall period."""
        while True:
            await asyncio.sleep(self._interval)
            if time.monotonic() - self._last >= self._stall_seconds:
                return


async def _guarded[T](
    guard: _StallGuard, cancelled: threading.Event, call: Coroutine[Any, Any, T]
) -> T:
    """Run an extractor call as a task next to a watchdog; abort the call on a stall.

    Both tasks are always cancelled and awaited before this returns, and `cancelled` is set
    whenever the call is abandoned so that thread-bound extractor work can stop too.
    """
    guard.reset()
    step = asyncio.create_task(call)
    watchdog = asyncio.create_task(guard.stalled())
    try:
        await asyncio.wait((step, watchdog), return_when=asyncio.FIRST_COMPLETED)
        if not step.done():
            raise PermanentError("PROCESSING_STALLED")
        return step.result()
    finally:
        if not step.done():
            cancelled.set()
        step.cancel()
        watchdog.cancel()
        await asyncio.gather(step, watchdog, return_exceptions=True)


@dataclass
class _Attempt:
    claim: Claim
    step: Step = "probe"


def _extra(attempt: _Attempt, event: str, **fields: object) -> dict[str, object]:
    extra: dict[str, object] = {
        "event": event,
        "material_id": str(attempt.claim.material_id),
        "step": attempt.step,
        "attempt": attempt.claim.attempt,
    }
    extra.update({key: value for key, value in fields.items() if value is not None})
    return extra


class Processor:
    def __init__(
        self,
        *,
        db: Database,
        settings: Settings,
        store: OriginalStore,
        extractors: Mapping[Kind, Extractor],
        indexer: Indexer,
        concepts: ConceptCatalogService | None = None,
    ) -> None:
        self._db = db
        self._settings = settings
        self._store = store
        self._extractors = extractors
        self._indexer = indexer
        self._concepts = concepts

    async def process(self, claim: Claim) -> None:
        """Run the remaining steps; on return the material is completed, failed or retrying.

        `LeaseLost` propagates untouched: the row belongs to someone else (or is gone) now.
        """
        attempt = _Attempt(claim)
        started = time.monotonic()
        try:
            await self._run(attempt)
        except LeaseLost:
            raise
        except PermanentError as error:
            await self._fail(attempt, error.code)
        except TransientError as error:
            await self._retry_or_fail(attempt, error.code)
        except Exception as error:
            # Only the type is logged: messages can carry file names or document text.
            await self._retry_or_fail(
                attempt, "PROCESSING_ERROR", error_type=type(error).__name__
            )
        else:
            MATERIALS_TOTAL.labels(kind=claim.kind, outcome="completed").inc()
            logger.info(
                "material completed",
                extra=_extra(
                    attempt,
                    "material_completed",
                    duration_ms=round((time.monotonic() - started) * 1000, 2),
                ),
            )

    async def _run(self, attempt: _Attempt) -> None:
        claim = attempt.claim
        if "indexed" not in claim.checkpoint:
            extraction = await self._probe_and_extract(attempt)
            async with self._step(attempt, "index"):
                await self._indexer.replace(claim, extraction)
        async with self._step(attempt, "finalize"):
            await claim.complete()
            if claim.kind == "audio" and self._concepts is not None:
                with contextlib.suppress(Exception):
                    await self._concepts.ensure_for_lecture(claim.lecture_id)

    async def _probe_and_extract(self, attempt: _Attempt) -> Extraction:
        claim = attempt.claim
        if claim.storage_key is None or not self._store.exists(claim.storage_key):
            # Typically an api and a worker that do not share the materials volume.
            raise PermanentError("ORIGINAL_MISSING")
        extractor = self._extractors[claim.kind]
        guard = _StallGuard(self._settings.materials_stall_seconds)

        async def progress(done: int, total: int, unit: str) -> None:
            guard.reset()
            await claim.set_progress(done, total, unit)

        async def put_checkpoint(key: str, value: JsonValue) -> None:
            guard.reset()
            await claim.put_checkpoint(key, value)

        ctx = ExtractionContext(
            path=self._store.path(claim.storage_key),
            language=claim.language,
            offset_ms=claim.offset_ms,
            checkpoint=dict(claim.checkpoint),
            put_checkpoint=put_checkpoint,
            progress=progress,
            cancelled=threading.Event(),
        )
        if "probe" not in claim.checkpoint:
            async with self._step(attempt, "probe"):
                probe = await _guarded(guard, ctx.cancelled, extractor.probe(ctx))
                await claim.record_probe(probe)
        async with self._step(attempt, "extract"):
            extraction = await _guarded(guard, ctx.cancelled, extractor.extract(ctx))
        return extraction

    @contextlib.asynccontextmanager
    async def _step(self, attempt: _Attempt, step: Step) -> AsyncIterator[None]:
        attempt.step = step
        await attempt.claim.set_step(step)
        started = time.monotonic()
        yield
        elapsed = time.monotonic() - started
        logger.info(
            "material step completed",
            extra=_extra(attempt, "material_step_completed", duration_ms=round(elapsed * 1000, 2)),
        )
        MATERIAL_STEP_SECONDS.labels(kind=attempt.claim.kind, step=step).observe(elapsed)

    async def _fail(self, attempt: _Attempt, code: str, *, error_type: str | None = None) -> None:
        claim = attempt.claim
        await claim.fail(code, step=attempt.step)
        MATERIALS_TOTAL.labels(kind=claim.kind, outcome="failed").inc()
        logger.warning(
            "material failed",
            extra=_extra(attempt, "material_failed", error_code=code, error_type=error_type),
        )

    async def _retry_or_fail(
        self, attempt: _Attempt, code: str, *, error_type: str | None = None
    ) -> None:
        claim = attempt.claim
        if claim.attempt >= self._settings.materials_max_attempts:
            await self._fail(attempt, code, error_type=error_type)
            return
        delay = min(
            self._settings.materials_retry_base_seconds * 4 ** (claim.attempt - 1),
            MAX_RETRY_DELAY_SECONDS,
        )
        await claim.schedule_retry(code, delay_seconds=delay)
        logger.warning(
            "material retry scheduled",
            extra=_extra(
                attempt, "material_retry_scheduled", error_code=code, error_type=error_type
            ),
        )
