#!/usr/bin/env python3
"""Real synthetic 40-student judge-demo orchestration.

This script does not inject Ripple state. It creates an isolated synthetic demo
through the real API, joins students through REST/WS, sends real Signal events
and exercises the real post-lecture APIs. With --cycles > 1 it reuses the same
lecture after the backend reset and proves that old Replay tokens are rejected.
AI source labels in the output are whatever the running API actually returned.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import ssl
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import websockets


def envelope(event_type: str, lecture_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "v": 1,
        "type": event_type,
        "msg_id": str(uuid.uuid4()),
        "ts": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "lecture_id": lecture_id,
        "payload": payload,
    }


async def recv_json(ws: Any) -> dict[str, Any]:
    raw = await ws.recv()
    return json.loads(raw.decode() if isinstance(raw, bytes) else raw)


async def wait_hello(ws: Any) -> None:
    while True:
        message = await asyncio.wait_for(recv_json(ws), timeout=20)
        if message.get("type") == "hello_ok":
            return
        if message.get("type") == "error":
            raise RuntimeError(f"WebSocket rejected hello: {message['payload']}")


async def professor_listener(
    ws_url: str,
    lecture_id: str,
    access_token: str,
    observed: list[dict[str, Any]],
    *,
    origin: str,
    ssl_context: ssl.SSLContext | None,
) -> None:
    async with websockets.connect(
        ws_url,
        origin=origin,
        ping_interval=None,
        ssl=ssl_context,
        open_timeout=20,
    ) as ws:
        await ws.send(
            json.dumps(
                envelope(
                    "hello", lecture_id, {"role": "professor", "access_token": access_token}
                )
            )
        )
        await wait_hello(ws)
        while True:
            message = await asyncio.wait_for(recv_json(ws), timeout=40)
            if message.get("type") == "ripple_update":
                observed.append(message["payload"])
            elif message.get("type") == "ping":
                await ws.send(json.dumps(envelope("pong", lecture_id, {})))


async def student_signal(
    ws_url: str,
    lecture_id: str,
    signal_token: str,
    delay: float,
    hold_seconds: float,
    *,
    origin: str,
    ssl_context: ssl.SSLContext | None,
) -> bool:
    await asyncio.sleep(delay)
    async with websockets.connect(
        ws_url,
        origin=origin,
        ping_interval=None,
        ssl=ssl_context,
        open_timeout=20,
    ) as ws:
        await ws.send(
            json.dumps(
                envelope("hello", lecture_id, {"role": "student", "signal_token": signal_token})
            )
        )
        await wait_hello(ws)
        await ws.send(
            json.dumps(
                envelope(
                    "student_signal",
                    lecture_id,
                    {
                        "client_seq": 1,
                        "kind": "lost",
                        "client_ts_ms": int(time.time() * 1000),
                    },
                )
            )
        )
        while True:
            message = await asyncio.wait_for(recv_json(ws), timeout=15)
            if message.get("type") == "signal_ack":
                accepted = bool(message["payload"].get("accepted"))
                await asyncio.sleep(hold_seconds)
                return accepted
            if message.get("type") == "error":
                return False


def _ssl_context(ca_file: str | None, insecure: bool) -> ssl.SSLContext | None:
    if not ca_file and not insecure:
        return None
    if insecure:
        context = ssl.create_default_context()
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return context
    return ssl.create_default_context(cafile=ca_file)


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--ws-url", default="ws://127.0.0.1:8000/ws")
    parser.add_argument("--app-url", default="http://localhost:3000")
    parser.add_argument("--origin", default=None, help="browser Origin sent to the WS gateway")
    parser.add_argument("--invite", default="DARIS-TEACH-2026")
    parser.add_argument("--students", type=int, default=40)
    parser.add_argument("--duration", type=float, default=90.0)
    parser.add_argument("--cycles", type=int, default=1)
    parser.add_argument("--ca-file", default=None, help="trust an internal CA for https/wss")
    parser.add_argument("--insecure", action="store_true", help="test only: skip TLS verification")
    parser.add_argument("--output", default="artifacts/judge-demo/latest.json")
    args = parser.parse_args()
    if args.students < 3:
        parser.error("--students must be at least 3 for Ripple cluster semantics")
    if args.cycles < 1:
        parser.error("--cycles must be at least 1")
    origin = args.origin or args.app_url
    ssl_context = _ssl_context(args.ca_file, args.insecure)
    verify: bool | ssl.SSLContext = True
    if args.insecure:
        verify = False
    elif ssl_context is not None:
        verify = ssl_context
    started_at = time.perf_counter()
    result: dict[str, Any] = {"synthetic": True, "students": args.students, "cycles": []}

    with httpx.Client(base_url=args.base_url, timeout=180, verify=verify) as client:
        login = client.post("/api/v1/auth/professor", json={"invite_code": args.invite})
        login.raise_for_status()
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        demo_response = client.post(
            "/api/v1/demo/lectures", headers=headers, json={"scenario": "bernoulli_ru"}
        )
        demo_response.raise_for_status()
        lecture = demo_response.json()
        lecture_id = lecture["lecture_id"]
        result["lecture"] = lecture
        previous_replay_token: str | None = None

        for cycle_number in range(1, args.cycles + 1):
            cycle_started = time.perf_counter()
            cycle: dict[str, Any] = {"cycle": cycle_number}
            client.post(
                f"/api/v1/lectures/{lecture_id}/control",
                headers=headers,
                json={"action": "start"},
            ).raise_for_status()

            joins = []
            for _ in range(args.students):
                joined = client.post(
                    "/api/v1/join", json={"join_code": lecture["join_code"]}
                )
                joined.raise_for_status()
                joins.append(joined.json())
            cycle["joined"] = len(joins)

            observed: list[dict[str, Any]] = []
            access_token = headers["Authorization"].split(" ", 1)[1]
            professor_task = asyncio.create_task(
                professor_listener(
                    args.ws_url,
                    lecture_id,
                    access_token,
                    observed,
                    origin=origin,
                    ssl_context=ssl_context,
                )
            )
            await asyncio.sleep(1)
            hold_seconds = max(7.0, args.duration - 20.0)
            signals = await asyncio.gather(
                *[
                    student_signal(
                        args.ws_url,
                        lecture_id,
                        item["signal_token"],
                        i * 0.25,
                        hold_seconds,
                        origin=origin,
                        ssl_context=ssl_context,
                    )
                    for i, item in enumerate(joins)
                ]
            )
            cycle["accepted_signals"] = sum(1 for accepted in signals if accepted)
            await asyncio.sleep(1.0)
            cycle["ripple_updates"] = len(observed)
            client.post(
                f"/api/v1/lectures/{lecture_id}/control",
                headers=headers,
                json={"action": "end"},
            ).raise_for_status()
            professor_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await professor_task

            if previous_replay_token is not None:
                old_replay = client.post(
                    "/api/v1/replay/start",
                    headers={"X-Replay-Token": previous_replay_token},
                    json={"lecture_id": lecture_id, "flagged_offsets_ms": [1000]},
                )
                cycle["previous_replay_token_status"] = old_replay.status_code
                cycle["previous_replay_token_rejected"] = old_replay.status_code == 401

            def generate(kind: str, max_concepts: int = 2) -> dict[str, Any]:
                response = client.post(
                    f"/api/v1/lectures/{lecture_id}/insights/generate",
                    headers=headers,
                    json={"kind": kind, "max_concepts": max_concepts},
                )
                if response.status_code >= 400:
                    raise RuntimeError(
                        f"generate {kind}: {response.status_code} {response.text[:500]}"
                    )
                return response.json()

            brief = generate("brief_next")
            client.post(
                f"/api/v1/lectures/{lecture_id}/insights/{brief['insight']['insight_id']}/approve",
                headers=headers,
            ).raise_for_status()
            handoff = generate("handoff")
            client.post(
                f"/api/v1/lectures/{lecture_id}/insights/{handoff['insight']['insight_id']}/approve",
                headers=headers,
            ).raise_for_status()
            published = client.post(
                f"/api/v1/lectures/{lecture_id}/insights/{handoff['insight']['insight_id']}/publish",
                headers=headers,
            )
            published.raise_for_status()
            cycle["brief_source"] = brief["source"]
            cycle["handoff_source"] = handoff["source"]
            cycle["handoff_url_issued"] = bool(published.json().get("handoff_url"))
            cycle["handoff_expires_at"] = published.json().get("expires_at")

            replay_headers = {"X-Replay-Token": joins[0]["replay_token"]}
            replay = client.post(
                "/api/v1/replay/start",
                headers=replay_headers,
                json={"lecture_id": lecture_id, "flagged_offsets_ms": [1000, 10000]},
            )
            replay.raise_for_status()
            moments = replay.json()["moments"]
            cycle["replay_moments"] = len(moments)
            cycle["replay_source"] = replay.json()["source"]
            if moments:
                cards = client.post(
                    "/api/v1/gapcards/generate",
                    headers=replay_headers,
                    json={
                        "lecture_id": lecture_id,
                        "moments": [{"moment_id": moments[0]["moment_id"], "outcome": "unclear"}],
                    },
                )
                cards.raise_for_status()
                cycle["gapcards"] = len(cards.json().get("cards", []))
                cycle["gapcards_source"] = cards.json().get("source")

            cohort = client.get(
                f"/api/v1/courses/{lecture['course_id']}/cohort-memory", headers=headers
            )
            cohort.raise_for_status()
            cycle["cohort_concepts"] = len(cohort.json().get("concepts", []))
            cycle["cohort_structural_gaps"] = len(cohort.json().get("structural_gaps", []))
            previous_replay_token = joins[0]["replay_token"]

            reset = client.post(
                f"/api/v1/demo/lectures/{lecture_id}/reset", headers=headers
            )
            reset.raise_for_status()
            cycle["reset_status"] = reset.json().get("status")
            cycle["reset_transcript_segments"] = reset.json().get("transcript_segments")
            cycle["wall_seconds"] = round(time.perf_counter() - cycle_started, 2)
            result["cycles"].append(cycle)
            result.update(cycle)

        result["wall_seconds"] = round(time.perf_counter() - started_at, 2)

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
