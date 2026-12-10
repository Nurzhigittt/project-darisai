"""Standalone material worker: `python -m app.worker`.

Builds only what the pipeline needs (no Ripple, no WebSocket, no AppContext) and runs the
worker loop until SIGTERM or SIGINT, then disconnects and exits.
"""

from __future__ import annotations

import asyncio
import logging
import signal

from app.axiom.embeddings import build_embedding_provider
from app.config import get_settings
from app.db import Database
from app.materials.runtime import MaterialsRuntime
from app.observability import configure_logging
from app.redis_client import RedisClient
from app.services.concepts import ConceptCatalogService
from app.services.lectures import LectureService

logger = logging.getLogger("daris.worker")


async def _run() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    db = Database(settings)
    redis = RedisClient(settings)
    embeddings = build_embedding_provider(settings)
    runtime = MaterialsRuntime.build(
        settings=settings,
        db=db,
        embeddings=embeddings,
        redis=redis,
        lectures=LectureService(db, settings),
        concepts=ConceptCatalogService(db),
    )
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(signum, stop.set)
    await db.connect()
    try:
        await redis.connect()
        if settings.axiom_embedding_prewarm:
            try:
                await embeddings.warmup()
                logger.info(
                    "embedding model prewarmed",
                    extra={"event": "embedding_prewarm", "component": "worker"},
                )
            except Exception:
                logger.warning(
                    "embedding prewarm failed; the first material loads the model",
                    extra={"event": "embedding_prewarm_failed", "component": "worker"},
                )
        await runtime.worker.run(stop)
    finally:
        try:
            await redis.disconnect()
        finally:
            await db.disconnect()


def main() -> None:
    asyncio.run(_run())


if __name__ == "__main__":
    main()
