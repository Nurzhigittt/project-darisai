from __future__ import annotations

import asyncio
import contextlib
import os
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

import asyncpg
import httpx
import pytest
from app.config import Settings
from app.context import AppContext
from app.db import Database
from app.main import create_app
from app.migrations import apply_migrations
from fastapi.testclient import TestClient
from redis.asyncio import Redis

TEST_DATABASE_URL = os.getenv(
    "TEST_DATABASE_URL", "postgresql://daris:daris@127.0.0.1:55432/daris_test"
)
TEST_REDIS_URL = os.getenv("TEST_REDIS_URL", "redis://127.0.0.1:6379/15")


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "environment": "test",
        "database_url": TEST_DATABASE_URL,
        "redis_url": TEST_REDIS_URL,
        "run_migrations": True,
        "auto_seed": True,
        "seed_professor_invite_code": "TEST-INVITE-CODE",
        "seed_professor_name": "Test Professor",
        "app_base_url": "http://localhost:3000",
        "public_ws_url": "ws://localhost:8000/ws",
        # Generated per test run. These are deliberately not reusable secrets.
        "jwt_secret": secrets.token_urlsafe(48),
        "token_signing_secret": secrets.token_urlsafe(48),
        "rate_limit_secret": secrets.token_urlsafe(48),
        "signal_token_ttl_minutes": 60,
        "replay_token_ttl_minutes": 180,
        "ripple_eval_interval_ms": 100,
        "ws_hello_timeout_seconds": 0.3,
        "axiom_embedding_provider": "fake",
        "axiom_llm_provider": "fake",
        "axiom_stt_provider": "disabled",
        "axiom_similarity_floor": 0.0,
        "rate_limit_auth_per_minute": 1000,
        "rate_limit_join_per_minute": 1000,
        "rate_limit_upload_per_hour": 1000,
    }
    values.update(overrides)
    return Settings(**values)


async def _reset_database() -> None:
    admin_url = TEST_DATABASE_URL.replace("/daris_test", "/postgres")
    connection = await asyncpg.connect(dsn=admin_url)
    try:
        await connection.execute(
            """
            SELECT pg_terminate_backend(pid)
            FROM pg_stat_activity
            WHERE datname = 'daris_test' AND pid <> pg_backend_pid()
            """
        )
        await connection.execute("DROP DATABASE IF EXISTS daris_test")
        await connection.execute("CREATE DATABASE daris_test")
    finally:
        await connection.close()
    test_connection = await asyncpg.connect(dsn=TEST_DATABASE_URL)
    try:
        await test_connection.execute("CREATE EXTENSION IF NOT EXISTS vector")
    finally:
        await test_connection.close()


@pytest.fixture(scope="session")
def settings() -> Settings:
    return make_settings()


@pytest.fixture(scope="session")
def reset_infrastructure(settings: Settings) -> Iterator[None]:
    asyncio.run(_reset_database())

    async def flush_redis() -> None:
        client = Redis.from_url(TEST_REDIS_URL, decode_responses=True)
        try:
            await client.flushdb()
        finally:
            await client.aclose()

    asyncio.run(flush_redis())
    yield


@pytest.fixture(scope="session")
def client(
    settings: Settings, reset_infrastructure: None
) -> Iterator[TestClient]:
    app = create_app(settings)
    with TestClient(app) as test_client:
        yield test_client


@contextlib.asynccontextmanager
async def running_app(
    tmp_path: Path, **overrides: object
) -> AsyncIterator[tuple[httpx.AsyncClient, AppContext]]:
    """The app with its lifespan running in the caller's event loop, over an ASGI transport."""
    settings = make_settings(
        materials_dir=str(tmp_path / "materials"),
        **{"materials_worker_mode": "external", **overrides},
    )
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        ctx: AppContext = app.state.ctx
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(transport=transport, base_url="http://api.test") as http:
                yield http, ctx
        finally:
            await ctx.db.execute("DELETE FROM materials")


@pytest.fixture
async def async_app(
    tmp_path: Path, reset_infrastructure: None
) -> AsyncIterator[tuple[httpx.AsyncClient, AppContext]]:
    async with running_app(tmp_path) as pair:
        yield pair


async def login(client: httpx.AsyncClient, invite_code: str = "TEST-INVITE-CODE") -> str:
    response = await client.post("/api/v1/auth/professor", json={"invite_code": invite_code})
    assert response.status_code == 200, response.text
    return str(response.json()["access_token"])


@pytest.fixture
async def db(settings: Settings, reset_infrastructure: None) -> AsyncIterator[Database]:
    await apply_migrations(settings)
    database = Database(settings)
    await database.connect()
    await database.execute("DELETE FROM materials")
    try:
        yield database
    finally:
        await database.execute("DELETE FROM materials")
        await database.disconnect()


@dataclass(frozen=True)
class LectureRef:
    id: UUID
    professor_id: UUID
    course_id: UUID
    language: str


_JOIN_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


@pytest.fixture
def make_lecture(db: Database) -> Callable[..., Awaitable[LectureRef]]:
    async def make(
        *, language: str = "ru", status: str = "ended", professor_id: UUID | None = None
    ) -> LectureRef:
        if professor_id is None:
            professor_id = await db.fetchval(
                "INSERT INTO professors (name, invite_code_hash) VALUES ($1, $2) RETURNING id",
                "Test Professor",
                secrets.token_hex(32),
            )
        course_id = await db.fetchval(
            "INSERT INTO courses (title, professor_id) VALUES ($1, $2) RETURNING id",
            f"Course {secrets.token_hex(4)}",
            professor_id,
        )
        join_code = "".join(secrets.choice(_JOIN_ALPHABET) for _ in range(6))
        started = "now() - interval '1 hour'" if status != "scheduled" else "NULL"
        ended = "now()" if status == "ended" else "NULL"
        lecture_id = await db.fetchval(
            f"""
            INSERT INTO lectures
                (course_id, professor_id, title, language, status, join_code, started_at, ended_at)
            VALUES ($1, $2, 'Test lecture', $3, $4, $5, {started}, {ended})
            RETURNING id
            """,  # noqa: S608
            course_id,
            professor_id,
            language,
            status,
            join_code,
        )
        return LectureRef(
            id=lecture_id, professor_id=professor_id, course_id=course_id, language=language
        )

    return make
