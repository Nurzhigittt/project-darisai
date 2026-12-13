"""The long-running material loop: claim, keep the lease alive, process, shut down gracefully.

Hides claiming, lease renewal in a task of its own (so CPU-bound work in threads cannot starve
it), abandoning an attempt whose lease is lost, the worker liveness key and the shutdown grace.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import socket
from datetime import UTC, datetime
from typing import Any

from app.config import Settings
from app.db import Database
from app.materials.claim import Claim
from app.materials.processor import Processor
from app.materials.service import Materials
from app.materials.types import LeaseLost
from app.redis_client import RedisClient

logger = logging.getLogger("daris.materials")

HEARTBEAT_KEY = "daris:worker:heartbeat"


class WorkerHeartbeat:
    """A best-effort liveness key for `/status`; it never affects processing."""

    def __init__(self, redis: RedisClient, *, ttl_seconds: int = 45) -> None:
        self._redis = redis
        self._ttl_seconds = ttl_seconds

    async def beat(self, worker_id: str) -> None:
        """Refresh the key; every live worker shares it, so the value is only the beat time."""
        with contextlib.suppress(Exception):
            await self._redis.client.set(
                HEARTBEAT_KEY, datetime.now(UTC).isoformat(), ex=self._ttl_seconds
            )

    async def alive(self) -> bool | None:
        """Whether any worker beat within the TTL; None when Redis is unreachable."""
        try:
            return bool(await self._redis.client.exists(HEARTBEAT_KEY))
        except Exception:
            return None


async def _cancel(task: asyncio.Task[Any]) -> None:
    """Cancel a task and wait until it has finished, consuming its outcome."""
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)


async def _wait_for_either(task: asyncio.Task[Any], stop: asyncio.Event) -> None:
    stopping = asyncio.create_task(stop.wait())
    try:
        await asyncio.wait((task, stopping), return_when=asyncio.FIRST_COMPLETED)
    finally:
        await _cancel(stopping)


async def _pause(stop: asyncio.Event, seconds: float) -> None:
    with contextlib.suppress(TimeoutError):
        await asyncio.wait_for(stop.wait(), timeout=seconds)


def _claim_fields(claim: Claim) -> dict[str, object]:
    return {"material_id": str(claim.material_id), "attempt": claim.attempt}


class MaterialWorker:
    def __init__(
        self,
        *,
        db: Database,
        settings: Settings,
        processor: Processor,
        materials: Materials | None = None,
        heartbeat: WorkerHeartbeat | None = None,
        worker_id: str | None = None,
        lease_seconds: float = 120.0,
        heartbeat_seconds: float = 30.0,
        poll_seconds: float = 2.0,
        sweep_seconds: float = 900.0,
    ) -> None:
        self._db = db
        self._settings = settings
        self._processor = processor
        self._materials = materials
        self._heartbeat = heartbeat
        self._worker_id = worker_id or f"{socket.gethostname()}:{os.getpid()}"
        self._lease_seconds = lease_seconds
        self._heartbeat_seconds = heartbeat_seconds
        self._poll_seconds = poll_seconds
        self._sweep_seconds = sweep_seconds

    async def run(self, stop: asyncio.Event) -> None:
        """Process materials until `stop` is set; a failed iteration is logged, never raised."""
        logger.info("material worker started", extra={"event": "worker_started"})
        sweeper = (
            asyncio.create_task(self._sweep_loop(stop)) if self._materials is not None else None
        )
        try:
            while not stop.is_set():
                if not await self._iterate(stop):
                    await _pause(stop, self._poll_seconds)
        finally:
            if sweeper is not None:
                await _cancel(sweeper)
            logger.info("material worker stopped", extra={"event": "worker_stopped"})

    async def _sweep_loop(self, stop: asyncio.Event) -> None:
        """Sweep at start and then every interval, independent of any processing attempt."""
        assert self._materials is not None
        while not stop.is_set():
            try:
                await self._materials.purge_expired()
            except Exception as error:
                # Only the type: messages can carry file names or document text.
                logger.warning(
                    "material sweep failed", extra={"error_type": type(error).__name__}
                )
            await _pause(stop, self._sweep_seconds)

    async def _iterate(self, stop: asyncio.Event) -> bool:
        """Run one `run_once`; once `stop` is set it gets the shutdown grace, then is cancelled.

        Returns whether a material was claimed. A failed iteration counts as idle, so the loop
        pauses before trying again.
        """
        attempt = asyncio.create_task(self.run_once(stop))
        try:
            await _wait_for_either(attempt, stop)
            if not attempt.done():
                await asyncio.wait(
                    (attempt,), timeout=self._settings.materials_shutdown_grace_seconds
                )
        finally:
            if not attempt.done():
                await _cancel(attempt)  # run_once hands its claim back when cancelled
        if attempt.cancelled():
            return True
        error = attempt.exception()
        if error is not None:
            # Only the type: messages can carry file names or document text.
            logger.warning(
                "material worker iteration failed", extra={"error_type": type(error).__name__}
            )
            return False
        return attempt.result()

    async def run_once(self, stop: asyncio.Event | None = None) -> bool:
        """Claim and process at most one material; False when the queue was empty.

        Once `stop` is set it claims nothing and returns False. A lost lease ends the attempt
        quietly (True). Cancelling `run_once` stops the attempt and releases the claim with its
        checkpoint intact, so another worker resumes it.
        """
        await self._beat()
        if stop is not None and stop.is_set():
            return False
        claim = await Claim.acquire(
            self._db,
            worker_id=self._worker_id,
            lease_seconds=self._lease_seconds,
            max_attempts=self._settings.materials_max_attempts,
        )
        if claim is None:
            return False
        logger.info("material claimed", extra={"event": "material_claimed", **_claim_fields(claim)})
        work = asyncio.create_task(self._processor.process(claim))
        keeper = asyncio.create_task(self._keep_alive(claim, work))
        try:
            # The keeper ends by itself once `work` is done; cancelling run_once cancels both,
            # and gather waits for both to finish before raising.
            await asyncio.gather(work, keeper, return_exceptions=True)
        except asyncio.CancelledError:
            with contextlib.suppress(LeaseLost):
                await claim.release()
            raise
        if work.cancelled():  # the keeper lost the lease and abandoned the attempt
            logger.warning("material lease lost", extra=_claim_fields(claim))
            return True
        try:
            work.result()
        except LeaseLost:
            logger.warning("material lease lost", extra=_claim_fields(claim))
        return True

    async def _keep_alive(self, claim: Claim, work: asyncio.Task[None]) -> None:
        """Renew the lease and beat every interval until `work` is done; cancel it on loss.

        Ending on its own, rather than being cancelled, means a renewal query in flight is
        never interrupted when an attempt finishes.
        """
        while True:
            await asyncio.wait((work,), timeout=self._heartbeat_seconds)
            if work.done():
                return
            try:
                await claim.heartbeat(self._lease_seconds)
            except LeaseLost:
                work.cancel()
                return
            except Exception as error:
                # The lease outlives a few missed renewals: try again on the next tick.
                logger.warning(
                    "material lease renewal failed",
                    extra={**_claim_fields(claim), "error_type": type(error).__name__},
                )
            await self._beat()

    async def _beat(self) -> None:
        if self._heartbeat is not None:
            await self._heartbeat.beat(self._worker_id)
