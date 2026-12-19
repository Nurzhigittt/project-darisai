from __future__ import annotations

import contextlib
import time
import uuid
from datetime import UTC, datetime
from uuid import UUID

from fastapi.testclient import TestClient


def _login(client: TestClient) -> str:
    response = client.post(
        "/api/v1/auth/professor", json={"invite_code": "TEST-INVITE-CODE"}
    )
    assert response.status_code == 200, response.text
    return str(response.json()["access_token"])


def _create_demo(client: TestClient, headers: dict[str, str]) -> dict[str, object]:
    response = client.post(
        "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
    )
    assert response.status_code == 201, response.text
    return dict(response.json())


def _control(client: TestClient, headers: dict[str, str], lecture_id: str, action: str) -> None:
    response = client.post(
        f"/api/v1/lectures/{lecture_id}/control",
        headers=headers,
        json={"action": action},
    )
    assert response.status_code == 200, response.text


def _ws_envelope(event_type: str, lecture_id: str, payload: dict[str, object]) -> dict[str, object]:
    return {
        "v": 1,
        "type": event_type,
        "msg_id": str(uuid.uuid4()),
        "ts": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "lecture_id": lecture_id,
        "payload": payload,
    }


def test_reset_invalidates_old_ws_signal_and_replay_capabilities_and_clears_counts(
    client: TestClient,
) -> None:
    token = _login(client)
    headers = {"Authorization": f"Bearer {token}"}
    group = client.post(
        "/api/v1/groups", headers=headers, json={"label": f"G-{uuid.uuid4().hex[:8]}"}
    )
    assert group.status_code == 201, group.text
    demo = _create_demo(client, headers)
    lecture_id = str(demo["lecture_id"])
    assert (
        client.put(
            f"/api/v1/lectures/{lecture_id}/groups",
            headers=headers,
            json={"group_ids": [group.json()["id"]]},
        ).status_code
        == 200
    )
    _control(client, headers, lecture_id, "start")
    joined = client.post("/api/v1/join", json={"join_code": demo["join_code"]})
    assert joined.status_code == 200, joined.text
    old_signal = joined.json()["signal_token"]
    old_replay = joined.json()["replay_token"]

    with client.websocket_connect("/ws") as ws:
        ws.send_json(
            _ws_envelope(
                "hello", lecture_id, {"role": "student", "signal_token": old_signal}
            )
        )
        assert ws.receive_json()["type"] == "hello_ok"
        ws.send_json(
            _ws_envelope(
                "student_signal",
                lecture_id,
                {
                    "client_seq": 1,
                    "kind": "lost",
                    "client_ts_ms": int(time.time() * 1000),
                },
            )
        )
        ack = ws.receive_json()
        assert ack["type"] == "signal_ack"
        assert ack["payload"]["accepted"] is True

        reset = client.post(f"/api/v1/demo/lectures/{lecture_id}/reset", headers=headers)
        assert reset.status_code == 200, reset.text
        # The old socket is closed by reset; draining any queued event is fine.
        with contextlib.suppress(Exception):
            ws.receive_json()

    with client.websocket_connect("/ws") as old_ws:
        old_ws.send_json(
            _ws_envelope(
                "hello", lecture_id, {"role": "student", "signal_token": old_signal}
            )
        )
        rejected = old_ws.receive_json()
        assert rejected["type"] == "error"
        assert rejected["payload"]["code"] == "UNAUTHORIZED"

    _control(client, headers, lecture_id, "start")
    fresh = client.post("/api/v1/join", json={"join_code": demo["join_code"]})
    assert fresh.status_code == 200, fresh.text
    with client.websocket_connect("/ws") as ws:
        ws.send_json(
            _ws_envelope(
                "hello",
                lecture_id,
                {"role": "student", "signal_token": fresh.json()["signal_token"]},
            )
        )
        assert ws.receive_json()["type"] == "hello_ok"
        ws.send_json(
            _ws_envelope(
                "student_signal",
                lecture_id,
                {
                    "client_seq": 1,
                    "kind": "lost",
                    "client_ts_ms": int(time.time() * 1000),
                },
            )
        )
        assert ws.receive_json()["payload"]["accepted"] is True
    _control(client, headers, lecture_id, "end")

    old_replay_response = client.post(
        "/api/v1/replay/start",
        headers={"X-Replay-Token": old_replay},
        json={"lecture_id": lecture_id, "flagged_offsets_ms": [1000]},
    )
    assert old_replay_response.status_code == 401, old_replay_response.text
    assert old_replay_response.json()["error"]["code"] == "UNAUTHORIZED"

    fresh_replay = client.post(
        "/api/v1/replay/start",
        headers={"X-Replay-Token": fresh.json()["replay_token"]},
        json={"lecture_id": lecture_id, "flagged_offsets_ms": [1000]},
    )
    assert fresh_replay.status_code == 200, fresh_replay.text
    assert fresh_replay.json()["source"] == "template"

    summary = client.get(f"/api/v1/lectures/{lecture_id}/summary", headers=headers)
    assert summary.status_code == 200, summary.text
    assert summary.json()["accepted_signals"] == 1
    assert summary.json()["unique_participants"] == 1

    # A third run without signals must start at zero rather than resurrecting
    # Redis totals from the two previous runs.
    assert (
        client.post(f"/api/v1/demo/lectures/{lecture_id}/reset", headers=headers).status_code
        == 200
    )
    _control(client, headers, lecture_id, "start")
    _control(client, headers, lecture_id, "end")
    empty = client.get(f"/api/v1/lectures/{lecture_id}/summary", headers=headers)
    assert empty.status_code == 200, empty.text
    assert empty.json()["accepted_signals"] == 0
    assert empty.json()["unique_participants"] == 0


async def test_expired_demo_is_blocked_before_join_control_and_replay(
    async_app: tuple[object, object],
) -> None:
    http, ctx = async_app
    login = await http.post(  # type: ignore[union-attr]
        "/api/v1/auth/professor", json={"invite_code": "TEST-INVITE-CODE"}
    )
    assert login.status_code == 200, login.text
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    first = await http.post(  # type: ignore[union-attr]
        "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
    )
    second = await http.post(  # type: ignore[union-attr]
        "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
    )
    assert first.status_code == second.status_code == 201
    first_demo = first.json()
    second_demo = second.json()
    first_id = first_demo["lecture_id"]
    await ctx.db.execute(  # type: ignore[union-attr]
        "UPDATE demo_sessions SET expires_at = now() - interval '1 minute' "
        "WHERE lecture_id = $1",
        UUID(first_id),
    )
    await ctx.db.execute(  # type: ignore[union-attr]
        "UPDATE demo_sessions SET expires_at = now() - interval '1 minute' "
        "WHERE lecture_id = $1",
        UUID(second_demo["lecture_id"]),
    )
    preview = await http.get(f"/api/v1/join/{first_demo['join_code']}/preview")  # type: ignore[union-attr]
    assert preview.status_code == 200, preview.text
    assert preview.json()["joinable"] is False
    join = await http.post("/api/v1/join", json={"join_code": first_demo["join_code"]})  # type: ignore[union-attr]
    assert join.status_code == 410, join.text
    assert join.json()["error"]["code"] == "DEMO_EXPIRED"
    start = await http.post(  # type: ignore[union-attr]
        f"/api/v1/lectures/{second_demo['lecture_id']}/control",
        headers=headers,
        json={"action": "start"},
    )
    assert start.status_code == 410, start.text
    cleanup = await http.post("/api/v1/demo/cleanup", headers=headers)  # type: ignore[union-attr]
    assert cleanup.status_code == 200, cleanup.text
    assert cleanup.json()["deleted_lectures"] == 2


async def test_demo_token_lifetime_is_clamped_to_the_session(
    async_app: tuple[object, object],
) -> None:
    http, _ctx = async_app
    login = await http.post(  # type: ignore[union-attr]
        "/api/v1/auth/professor", json={"invite_code": "TEST-INVITE-CODE"}
    )
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    created = await http.post(  # type: ignore[union-attr]
        "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
    )
    assert created.status_code == 201, created.text
    demo = created.json()
    joined = await http.post("/api/v1/join", json={"join_code": demo["join_code"]})  # type: ignore[union-attr]
    assert joined.status_code == 200, joined.text
    expires = datetime.fromisoformat(str(demo["expires_at"]).replace("Z", "+00:00"))
    signal_expires = datetime.fromisoformat(
        joined.json()["signal_token_expires_at"].replace("Z", "+00:00")
    )
    replay_expires = datetime.fromisoformat(
        joined.json()["replay_token_expires_at"].replace("Z", "+00:00")
    )
    assert signal_expires <= expires
    assert replay_expires <= expires


async def test_replay_close_time_is_enforced_server_side(
    async_app: tuple[object, object],
) -> None:
    http, ctx = async_app
    login = await http.post(  # type: ignore[union-attr]
        "/api/v1/auth/professor", json={"invite_code": "TEST-INVITE-CODE"}
    )
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    created = await http.post(  # type: ignore[union-attr]
        "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
    )
    assert created.status_code == 201, created.text
    demo = created.json()
    lecture_id = demo["lecture_id"]
    started = await http.post(  # type: ignore[union-attr]
        f"/api/v1/lectures/{lecture_id}/control",
        headers=headers,
        json={"action": "start"},
    )
    assert started.status_code == 200, started.text
    await ctx.db.execute(  # type: ignore[union-attr]
        "UPDATE lectures SET replay_closes_at = now() + interval '1 hour' WHERE id = $1",
        UUID(lecture_id),
    )
    joined = await http.post("/api/v1/join", json={"join_code": demo["join_code"]})  # type: ignore[union-attr]
    assert joined.status_code == 200, joined.text
    ended = await http.post(  # type: ignore[union-attr]
        f"/api/v1/lectures/{lecture_id}/control",
        headers=headers,
        json={"action": "end"},
    )
    assert ended.status_code == 200, ended.text
    await ctx.db.execute(  # type: ignore[union-attr]
        "UPDATE lectures SET replay_closes_at = now() - interval '1 minute' WHERE id = $1",
        UUID(lecture_id),
    )
    replay = await http.post(  # type: ignore[union-attr]
        "/api/v1/replay/start",
        headers={"X-Replay-Token": joined.json()["replay_token"]},
        json={"lecture_id": lecture_id, "flagged_offsets_ms": [1000]},
    )
    assert replay.status_code == 410, replay.text
    assert replay.json()["error"]["code"] == "REPLAY_CLOSED"

    second = await http.post(  # type: ignore[union-attr]
        "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
    )
    second_demo = second.json()
    await http.post(  # type: ignore[union-attr]
        f"/api/v1/lectures/{second_demo['lecture_id']}/control",
        headers=headers,
        json={"action": "start"},
    )
    await ctx.db.execute(  # type: ignore[union-attr]
        "UPDATE lectures SET replay_closes_at = now() - interval '1 minute' "
        "WHERE id = $1",
        UUID(second_demo["lecture_id"]),
    )
    late_join = await http.post("/api/v1/join", json={"join_code": second_demo["join_code"]})  # type: ignore[union-attr]
    assert late_join.status_code == 200, late_join.text
    exp = datetime.fromisoformat(
        late_join.json()["replay_token_expires_at"].replace("Z", "+00:00")
    )
    assert exp <= datetime.now(UTC)
    await http.post(  # type: ignore[union-attr]
        f"/api/v1/lectures/{second_demo['lecture_id']}/control",
        headers=headers,
        json={"action": "end"},
    )
    late_replay = await http.post(  # type: ignore[union-attr]
        "/api/v1/replay/start",
        headers={"X-Replay-Token": late_join.json()["replay_token"]},
        json={
            "lecture_id": second_demo["lecture_id"],
            "flagged_offsets_ms": [1000],
        },
    )
    assert late_replay.status_code in {401, 410}, late_replay.text


def test_reset_fences_joins_and_heartbeats_during_purge(client: TestClient, monkeypatch) -> None:
    import pytest
    from app.errors import AppError
    from app.schemas.ws import StudentSignalPayload
    from app.services.tokens import session_epoch_key

    headers = {"Authorization": f"Bearer {_login(client)}"}
    demo = _create_demo(client, headers)
    lecture_id = UUID(str(demo["lecture_id"]))
    ctx = client.app.state.ctx
    original = ctx.demo._purge_redis
    observed = []

    async def inspect_purge(key, **kwargs):
        await original(key, **kwargs)
        epoch = await ctx.redis.client.get(session_epoch_key(key))
        assert epoch is not None
        observed.append(int(epoch))
        stale = int(epoch) - 1
        with pytest.raises(AppError):
            await ctx.student_tokens.issue(key, session_epoch=stale)
        # The gateway may already hold a live snapshot from before the SQL lock.
        ack = await ctx.signals.process(
            lecture={"id": key, "status": "live", "session_epoch": stale},
            token_hash="expired",
            payload=StudentSignalPayload(client_seq=1),
        )
        assert not ack.accepted and ack.reason == "invalid_token"
        assert await ctx.signals.total_accepted(key) == 0
        await ctx.signals.mark_heartbeat(key, "expired", stale)
        assert await ctx.signals.active_count(key) == 0
        assert not await ctx.redis.client.exists(f"daris:signal_tokens:{key}")

    monkeypatch.setattr(ctx.demo, "_purge_redis", inspect_purge)
    from concurrent.futures import ThreadPoolExecutor

    def reset(_):
        return client.post(f"/api/v1/demo/lectures/{lecture_id}/reset", headers=headers).status_code

    with ThreadPoolExecutor(2) as pool:
        assert list(pool.map(reset, range(2))) == [200, 200]
    assert observed[1] == observed[0] + 1
