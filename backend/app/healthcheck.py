"""Tiny container health probes that do not expose HTTP or log secrets."""

from __future__ import annotations

import asyncio
import os
import sys

from redis.asyncio import Redis


async def _worker_alive() -> bool:
    client = Redis.from_url(
        os.environ["REDIS_URL"],
        socket_connect_timeout=3,
        socket_timeout=3,
        decode_responses=True,
    )
    try:
        return bool(await client.exists("daris:worker:heartbeat"))
    finally:
        await client.aclose()


def main() -> None:
    if len(sys.argv) != 2 or sys.argv[1] != "worker":
        raise SystemExit("usage: python -m app.healthcheck worker")
    try:
        alive = asyncio.run(_worker_alive())
    except Exception:
        raise SystemExit(1) from None
    raise SystemExit(0 if alive else 1)


if __name__ == "__main__":
    main()
