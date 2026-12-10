from __future__ import annotations

import uuid
from collections.abc import AsyncIterator

import pytest
from app.errors import AppError
from app.redis_client import RedisClient
from app.services.rate_limit import RateLimiter

from tests.conftest import make_settings


@pytest.fixture
async def redis_client() -> AsyncIterator[RedisClient]:
    client = RedisClient(make_settings())
    await client.connect()
    try:
        yield client
    finally:
        await client.disconnect()


async def test_enforce_upload_allows_the_limit_then_429s_with_retry_after(
    redis_client: RedisClient,
) -> None:
    limiter = RateLimiter(redis_client, make_settings(rate_limit_upload_per_hour=2))
    professor_id = uuid.uuid4()
    key = f"daris:rl:upload:{professor_id}"

    await limiter.enforce_upload(professor_id)
    await limiter.enforce_upload(professor_id)
    with pytest.raises(AppError) as raised:
        await limiter.enforce_upload(professor_id)

    assert raised.value.status_code == 429
    assert raised.value.code == "RATE_LIMITED"
    assert raised.value.headers == {"Retry-After": "3600"}
    ttl = await redis_client.client.ttl(key)
    assert 0 < ttl <= 3600
    await redis_client.client.delete(key)
