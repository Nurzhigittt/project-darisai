from __future__ import annotations

import json
import math
from datetime import UTC, datetime
from uuid import UUID

from app.config import Settings
from app.errors import AppError
from app.redis_client import RedisClient
from app.security import TokenClaims, TokenCodec, TokenError


def session_epoch_key(lecture_id: UUID) -> str:
    return f"daris:session_epoch:{lecture_id}"


class StudentTokenService:
    """Issues and validates separately scoped temporary student credentials.

    Signal tokens are HMAC-signed and their hashes are stored in Redis for
    revocation and scope enforcement. Replay tokens are signed stateless
    credentials with a longer lifetime and cannot authorize live participation.
    """

    def __init__(self, redis_client: RedisClient, codec: TokenCodec, settings: Settings) -> None:
        self._redis = redis_client
        self._codec = codec
        self._settings = settings

    async def issue(
        self,
        lecture_id: UUID,
        *,
        group_id: UUID | None = None,
        replay_closes_at: datetime | None = None,
        session_epoch: int = 0,
        not_after: datetime | None = None,
    ) -> tuple[TokenClaims, TokenClaims]:
        signal_ttl = self._settings.signal_token_ttl_seconds
        replay_ttl = self.replay_ttl_seconds(replay_closes_at)
        if not_after is not None:
            # Round down and keep one second of headroom because token expiry is
            # an integer Unix timestamp. A demo token must never outlive the
            # demo session by even a fraction of a second.
            remaining = (
                math.floor((not_after - datetime.now(UTC)).total_seconds()) - 1
            )
            if remaining <= 0:
                raise AppError(410, "DEMO_EXPIRED", "This demo session has expired.")
            signal_ttl = min(signal_ttl, remaining)
            replay_ttl = min(replay_ttl, remaining)
        signal = self._codec.issue(
            scope="signal",
            lecture_id=lecture_id,
            ttl_seconds=signal_ttl,
            session_epoch=session_epoch,
        )
        replay = self._codec.issue(
            scope="replay",
            lecture_id=lecture_id,
            ttl_seconds=replay_ttl,
            session_epoch=session_epoch,
        )
        key = f"daris:signal_token:{signal.token_hash}"
        payload = {
            "lecture_id": str(lecture_id),
            "scope": "signal",
            "issued_at": signal.issued_at,
            "expires_at": signal.expires_at,
            "session_epoch": session_epoch,
        }
        if group_id is not None:
            # The chosen group is a label, not an identity. It only lets signals be
            # counted per group and expires with the token.
            payload["group_id"] = str(group_id)
        registry = f"daris:signal_tokens:{lecture_id}"
        # Register only while this join still belongs to the current run.
        registered = await self._redis.client.eval(
            """
            local epoch = redis.call('GET', KEYS[1])
            if epoch and tonumber(epoch) > tonumber(ARGV[1]) then return 0 end
            redis.call('SET', KEYS[1], ARGV[1])
            redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
            redis.call('SADD', KEYS[3], ARGV[4])
            redis.call('EXPIRE', KEYS[3], ARGV[3])
            return 1
            """,
            3, session_epoch_key(lecture_id), key, registry, session_epoch,
            json.dumps(payload, separators=(",", ":")), signal_ttl, signal.token_hash,
        )
        if not registered:
            raise AppError(409, "SESSION_CHANGED", "Lecture reset. Please join again.")
        return signal, replay

    def replay_ttl_seconds(self, replay_closes_at: datetime | None) -> int:
        """Replay lifetime: the professor's closing time when set, else the default."""

        if replay_closes_at is None:
            return self._settings.replay_token_ttl_seconds
        # Rounded up: tokens count whole seconds from a floored "now", so the review
        # closes at the professor's exact minute, not one second before it.
        remaining = math.ceil((replay_closes_at - datetime.now(UTC)).total_seconds())
        return max(0, remaining)

    async def signal_token_group(self, token_hash: str) -> str | None:
        stored = await self._redis.client.get(f"daris:signal_token:{token_hash}")
        if stored is None:
            return None
        try:
            metadata = json.loads(stored)
        except json.JSONDecodeError:
            return None
        group = metadata.get("group_id") if isinstance(metadata, dict) else None
        return str(group) if group else None

    async def validate_signal_token(
        self,
        raw_token: str,
        lecture_id: UUID,
        *,
        expected_session_epoch: int | None = None,
    ) -> TokenClaims:
        try:
            claims = self._codec.verify(
                raw_token,
                expected_scope="signal",
                expected_lecture=lecture_id,
                expected_session_epoch=expected_session_epoch,
            )
        except TokenError as exc:
            raise AppError(401, "UNAUTHORIZED", "The participation token is not valid.") from exc
        stored = await self._redis.client.get(f"daris:signal_token:{claims.token_hash}")
        if stored is None:
            raise AppError(
                401,
                "UNAUTHORIZED",
                "The participation token has expired or was already cleaned up.",
            )
        try:
            metadata = json.loads(stored)
        except json.JSONDecodeError as exc:
            raise AppError(401, "UNAUTHORIZED", "The participation token is not valid.") from exc
        if (
            metadata.get("scope") != "signal"
            or metadata.get("lecture_id") != str(lecture_id)
            or metadata.get("expires_at") != claims.expires_at
            or int(metadata.get("session_epoch", 0)) != claims.session_epoch
        ):
            raise AppError(401, "UNAUTHORIZED", "The participation token is not valid.")
        return claims

    def validate_replay_token(
        self,
        raw_token: str,
        lecture_id: UUID,
        *,
        expected_session_epoch: int | None = None,
    ) -> TokenClaims:
        try:
            return self._codec.verify(
                raw_token,
                expected_scope="replay",
                expected_lecture=lecture_id,
                expected_session_epoch=expected_session_epoch,
            )
        except TokenError as exc:
            raise AppError(401, "UNAUTHORIZED", "The replay token is not valid.") from exc

    @staticmethod
    def assert_session_epoch(claims: TokenClaims, session_epoch: int) -> None:
        if claims.session_epoch != session_epoch:
            raise AppError(
                401,
                "UNAUTHORIZED",
                "This session has ended. Rejoin to continue.",
            )

    @staticmethod
    def expiries(signal: TokenClaims, replay: TokenClaims) -> tuple[datetime, datetime]:
        return (
            datetime.fromtimestamp(signal.expires_at, tz=UTC),
            datetime.fromtimestamp(replay.expires_at, tz=UTC),
        )
