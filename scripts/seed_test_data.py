#!/usr/bin/env python3
"""Seed local DärisAI test data through the real API.

Everything goes through the running API, WebSocket gateway and materials worker; no
database state is injected. The students are synthetic, the transcript is the bundled
synthetic Bernoulli scenario and the PDF is ``scripts/seed_data/bernoulli-notes.pdf``.
Development use only.

    python scripts/seed_test_data.py
        Creates a test course with five ended lectures (signals, Ripple clusters,
        transcript, PDF, BriefNext and Handoff in different review states), one
        lecture prepared for a live test and one empty lecture.

    python scripts/seed_test_data.py crowd --lecture-id <id>
        Waits until the lecture is started, then keeps synthetic students in it for
        about six minutes and sends bursts of signals aligned with the transcript.

    python scripts/seed_test_data.py finish [--course-id <id>]
        Post-lecture data for an existing test course: BriefNext and Handoff (needs an
        LLM provider; skipped with a note otherwise), course memory, autonomy, report.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import time
import uuid
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import websockets

ROOT = Path(__file__).resolve().parent.parent
TRANSCRIPT = ROOT / "backend" / "app" / "demo" / "scenarios" / "bernoulli_ru.json"
PDF = ROOT / "scripts" / "seed_data" / "bernoulli-notes.pdf"
RESULT = ROOT / "artifacts" / "seed" / "latest.json"
ORIGIN = "http://localhost:3000"
APP_URL = "http://localhost:3000"

COURSE_TITLE = "Гидродинамика — тестовые данные"
GROUP_SECONDS = 185
STUDENTS_PER_GROUP = 24
BACKGROUND_SIGNALS = 6
SIGNAL_SPACING_S = 16  # the server cooldown is 15 s per student

# Bursts of "lost" signals per group: (second of the lecture, number of students).
# The burst at 100 s (the Bernoulli equation) repeats in every group, so course
# memory sees a recurring gap; the others differ between groups.
GROUP_BURSTS: dict[int, list[tuple[int, int]]] = {
    1: [(62, 6), (100, 8)],
    2: [(20, 5), (100, 8), (150, 6)],
    3: [(100, 8), (130, 6), (150, 6)],
    4: [(40, 5), (100, 8)],
    5: [(100, 8), (150, 6), (170, 6)],
}
GROUP_TITLE = "Принцип Бернулли — группа {number} (тест)"
LIVE_TEST_TITLE = "Принцип Бернулли — живой тест (вход с телефона)"
EMPTY_TITLE = "Уравнение неразрывности — пустая лекция (тест)"
CROWD_BURSTS: list[tuple[int, int]] = [(65, 5), (102, 6), (155, 5), (230, 6), (290, 5)]
CROWD_SECONDS = 370


def envelope(event_type: str, lecture_id: str, payload: dict[str, Any]) -> str:
    return json.dumps(
        {
            "v": 1,
            "type": event_type,
            "msg_id": str(uuid.uuid4()),
            "ts": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "lecture_id": lecture_id,
            "payload": payload,
        }
    )


def invite_code(explicit: str | None) -> str:
    if explicit:
        return explicit
    if os.environ.get("SEED_PROFESSOR_INVITE_CODE"):
        return os.environ["SEED_PROFESSOR_INVITE_CODE"]
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if line.startswith("SEED_PROFESSOR_INVITE_CODE="):
                return line.split("=", 1)[1].strip()
    raise SystemExit("Set SEED_PROFESSOR_INVITE_CODE or pass --invite.")


def plan_signals(
    students: int, bursts: list[tuple[int, int]], background: int, duration: int, rng: random.Random
) -> list[list[float]]:
    """Return, per student, the lecture seconds at which that student signals."""

    times: list[list[float]] = [[] for _ in range(students)]

    def free(index: int, at: float) -> bool:
        return all(abs(at - other) >= SIGNAL_SPACING_S for other in times[index])

    for start, count in bursts:
        order = list(range(students))
        rng.shuffle(order)
        chosen = [index for index in order if free(index, start)][:count]
        for position, index in enumerate(chosen):
            times[index].append(start + position * 4.0 / max(1, count) + rng.random() * 0.3)
    for _ in range(background):
        for _attempt in range(30):
            index = rng.randrange(students)
            at = rng.uniform(5, duration - 10)
            if free(index, at):
                times[index].append(at)
                break
    return [sorted(item) for item in times]


async def sleep_until(target: float) -> None:
    await asyncio.sleep(max(0.0, target - asyncio.get_running_loop().time()))


async def wait_for_hello(ws: Any) -> None:
    while True:
        raw = await asyncio.wait_for(ws.recv(), timeout=15)
        message = json.loads(raw)
        if message.get("type") == "hello_ok":
            return
        if message.get("type") == "error":
            raise RuntimeError(f"WebSocket hello rejected: {message.get('payload')}")


async def run_student(
    ws_url: str,
    lecture_id: str,
    signal_token: str,
    signal_at: list[float],
    t0: float,
    stay_until: float,
    stats: Counter[str],
) -> None:
    try:
        async with websockets.connect(ws_url, origin=ORIGIN, ping_interval=None, open_timeout=20) as ws:
            await ws.send(envelope("hello", lecture_id, {"role": "student", "signal_token": signal_token}))
            await wait_for_hello(ws)
            stats["connected"] += 1
            acks: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

            async def reader() -> None:
                async for raw in ws:
                    message = json.loads(raw)
                    if message.get("type") == "ping":
                        await ws.send(envelope("pong", lecture_id, {}))
                    elif message.get("type") == "signal_ack":
                        acks.put_nowait(message.get("payload") or {})

            async def pinger() -> None:
                # A client ping marks the student as active for Ripple.
                while True:
                    await ws.send(envelope("ping", lecture_id, {}))
                    await asyncio.sleep(15)

            tasks = [asyncio.create_task(reader()), asyncio.create_task(pinger())]
            try:
                for seq, at in enumerate(signal_at, start=1):
                    await sleep_until(t0 + at)
                    payload = {"client_seq": seq, "kind": "lost", "client_ts_ms": int(time.time() * 1000)}
                    await ws.send(envelope("student_signal", lecture_id, payload))
                    try:
                        ack = await asyncio.wait_for(acks.get(), timeout=10)
                    except TimeoutError:
                        stats["signals_without_ack"] += 1
                        continue
                    if ack.get("accepted"):
                        stats["signals_accepted"] += 1
                    else:
                        stats[f"signals_rejected_{ack.get('reason')}"] += 1
                await sleep_until(stay_until)
            finally:
                for task in tasks:
                    task.cancel()
    except websockets.ConnectionClosed:
        stats["closed_by_server"] += 1


async def watch_ripple(
    ws_url: str, lecture_id: str, access_token: str, stop: asyncio.Event, stats: dict[str, Any]
) -> None:
    labels: Counter[str] = Counter()
    try:
        async with websockets.connect(ws_url, origin=ORIGIN, ping_interval=None, open_timeout=20) as ws:
            await ws.send(envelope("hello", lecture_id, {"role": "professor", "access_token": access_token}))
            await wait_for_hello(ws)
            while not stop.is_set():
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1)
                except TimeoutError:
                    continue
                message = json.loads(raw)
                if message.get("type") == "ping":
                    await ws.send(envelope("pong", lecture_id, {}))
                elif message.get("type") == "ripple_update":
                    payload = message.get("payload") or {}
                    stats["ripple_updates"] = stats.get("ripple_updates", 0) + 1
                    stats["max_intensity"] = max(stats.get("max_intensity", 0.0), float(payload.get("intensity") or 0.0))
                    labels[str(payload.get("status_label"))] += 1
    except websockets.ConnectionClosed:
        pass
    stats["status_labels"] = dict(labels)


class AIUnavailable(RuntimeError):
    """The API answered 503 AI_UNAVAILABLE: no LLM provider is configured."""


async def api(client: httpx.AsyncClient, method: str, path: str, **kwargs: Any) -> Any:
    response = await client.request(method, path, **kwargs)
    if response.status_code == 503 and "AI_UNAVAILABLE" in response.text:
        raise AIUnavailable(f"{method} {path}")
    if response.status_code >= 400:
        raise RuntimeError(f"{method} {path}: {response.status_code} {response.text[:400]}")
    return response.json() if response.content else None


async def login(client: httpx.AsyncClient, invite: str) -> str:
    body = await api(client, "POST", "/api/v1/auth/professor", json={"invite_code": invite})
    return str(body["access_token"])


async def join_students(client: httpx.AsyncClient, join_code: str, count: int) -> list[dict[str, Any]]:
    return [await api(client, "POST", "/api/v1/join", json={"join_code": join_code}) for _ in range(count)]


async def prepare_lecture(
    client: httpx.AsyncClient, headers: dict[str, str], lecture_id: str, segments: list[dict[str, Any]]
) -> str:
    await api(
        client,
        "POST",
        f"/api/v1/lectures/{lecture_id}/transcript/import",
        headers=headers,
        json={"language": "ru", "segments": segments, "synthetic": True},
    )
    material = await api(
        client,
        "POST",
        f"/api/v1/lectures/{lecture_id}/materials",
        headers=headers,
        files={"file": (PDF.name, PDF.read_bytes(), "application/pdf")},
        data={"language": "ru", "offset_ms": "0"},
    )
    return str(material.get("material_id") or material.get("id"))


async def wait_materials(client: httpx.AsyncClient, headers: dict[str, str], ids: list[str]) -> dict[str, str]:
    statuses: dict[str, str] = {}
    deadline = time.monotonic() + 600
    while time.monotonic() < deadline:
        for material_id in ids:
            body = await api(client, "GET", f"/api/v1/materials/{material_id}", headers=headers)
            statuses[material_id] = str(body["status"])
        if all(status in {"completed", "failed"} for status in statuses.values()):
            break
        await asyncio.sleep(3)
    return statuses


async def seed(args: argparse.Namespace) -> None:
    rng = random.Random(args.seed)  # noqa: S311 - signal timing, not security
    segments = json.loads(TRANSCRIPT.read_text(encoding="utf-8"))["segments"]
    async with httpx.AsyncClient(base_url=args.base_url, timeout=180) as client:
        token = await login(client, invite_code(args.invite))
        headers = {"Authorization": f"Bearer {token}"}
        course = await api(client, "POST", "/api/v1/courses", headers=headers, json={"title": COURSE_TITLE})
        course_id = str(course["id"])

        async def create(title: str) -> dict[str, Any]:
            body = {"course_id": course_id, "title": title, "language": "ru"}
            return dict(await api(client, "POST", "/api/v1/lectures", headers=headers, json=body))

        groups = [await create(GROUP_TITLE.format(number=number)) for number in GROUP_BURSTS]
        live_test = await create(LIVE_TEST_TITLE)
        await create(EMPTY_TITLE)
        print(f"course {course_id}: {len(groups)} group lectures, a live-test lecture and an empty lecture")

        material_ids = [await prepare_lecture(client, headers, str(lecture["lecture_id"]), segments) for lecture in [*groups, live_test]]
        print("transcripts imported and PDFs uploaded")

        for lecture in groups:
            await api(client, "POST", f"/api/v1/lectures/{lecture['lecture_id']}/control", headers=headers, json={"action": "start"})
        joins = {str(lecture["lecture_id"]): await join_students(client, lecture["join_code"], STUDENTS_PER_GROUP) for lecture in groups}
        print(f"{len(groups)} lectures live, {STUDENTS_PER_GROUP} synthetic students each; running {GROUP_SECONDS} s of signals")

        loop = asyncio.get_running_loop()
        t0 = loop.time() + 2
        stop = asyncio.Event()
        student_stats: dict[str, Counter[str]] = {}
        ripple_stats: dict[str, dict[str, Any]] = {}
        tasks: list[asyncio.Task[None]] = []
        for number, lecture in zip(GROUP_BURSTS, groups, strict=True):
            lecture_id = str(lecture["lecture_id"])
            student_stats[lecture_id] = Counter()
            ripple_stats[lecture_id] = {}
            tasks.append(asyncio.create_task(watch_ripple(args.ws_url, lecture_id, token, stop, ripple_stats[lecture_id])))
            plans = plan_signals(STUDENTS_PER_GROUP, GROUP_BURSTS[number], BACKGROUND_SIGNALS, GROUP_SECONDS, rng)
            for join, plan in zip(joins[lecture_id], plans, strict=True):
                tasks.append(
                    asyncio.create_task(
                        run_student(args.ws_url, lecture_id, join["signal_token"], plan, t0, t0 + GROUP_SECONDS, student_stats[lecture_id])
                    )
                )
        await sleep_until(t0 + GROUP_SECONDS)
        for lecture in groups:
            await api(client, "POST", f"/api/v1/lectures/{lecture['lecture_id']}/control", headers=headers, json={"action": "end"})
        stop.set()
        await asyncio.gather(*tasks, return_exceptions=True)
        print("group lectures ended")

        statuses = await wait_materials(client, headers, material_ids)
        print(f"materials: {dict(Counter(statuses.values()))}")
        live_stats = {
            lecture_id: {"students": dict(student_stats[lecture_id]), "ripple": ripple_stats[lecture_id]}
            for lecture_id in student_stats
        }
        await finish(client, headers, course_id, joins=joins, live_stats=live_stats)


async def latest_course_id(client: httpx.AsyncClient, headers: dict[str, str]) -> str:
    courses = [item for item in await api(client, "GET", "/api/v1/courses", headers=headers) if item["title"] == COURSE_TITLE]
    if not courses:
        raise SystemExit("No test course found; run the seed first.")
    return str(max(courses, key=lambda item: str(item["created_at"]))["id"])


async def review_insights(client: httpx.AsyncClient, headers: dict[str, str], number: int, lecture_id: str) -> dict[str, Any]:
    """Generate BriefNext and Handoff once and leave them in different review states."""

    existing = {item["kind"]: item for item in await api(client, "GET", f"/api/v1/lectures/{lecture_id}/insights", headers=headers)}
    entry: dict[str, Any] = {}

    async def generate(kind: str) -> str:
        body = {"kind": kind, "max_concepts": 3}
        created = await api(client, "POST", f"/api/v1/lectures/{lecture_id}/insights/generate", headers=headers, json=body)
        entry[f"{kind}_source"] = created.get("source")
        return str(created["insight"]["insight_id"])

    async def act(insight_id: str, action: str, **kwargs: Any) -> Any:
        return await api(client, "POST", f"/api/v1/lectures/{lecture_id}/insights/{insight_id}/{action}", headers=headers, **kwargs)

    if "brief_next" in existing:
        entry["brief_status"] = existing["brief_next"]["status"]
    else:
        brief_id = await generate("brief_next")
        if number != 5:
            await act(brief_id, "approve")
            entry["brief_status"] = "approved"
        else:
            entry["brief_status"] = "pending_approval"
    if "handoff" in existing:
        entry["handoff_status"] = existing["handoff"]["status"]
    else:
        handoff_id = await generate("handoff")
        if number == 1:
            await act(handoff_id, "approve")
            published = await act(handoff_id, "publish")
            entry["handoff_status"] = "published"
            entry["handoff_url"] = published.get("handoff_url")
        elif number == 2:
            await act(handoff_id, "approve")
            entry["handoff_status"] = "approved"
        elif number == 4:
            await act(handoff_id, "reject", json={"reason": "Тестовые данные: пример отклонённого Handoff."})
            entry["handoff_status"] = "rejected"
        else:
            entry["handoff_status"] = "pending_approval"
    return entry


async def finish(
    client: httpx.AsyncClient,
    headers: dict[str, str],
    course_id: str,
    joins: dict[str, list[dict[str, Any]]] | None = None,
    live_stats: dict[str, dict[str, Any]] | None = None,
) -> None:
    """Post-lecture data: insights, a Replay check, course memory and autonomy, then a report."""

    result: dict[str, Any] = {
        "synthetic": True,
        "updated_at": datetime.now(UTC).isoformat(),
        "course": {"id": course_id, "title": COURSE_TITLE, "cohort_url": f"{APP_URL}/cohort/{course_id}"},
    }
    lectures = [item for item in await api(client, "GET", "/api/v1/lectures", headers=headers) if str(item["course_id"]) == course_id]
    by_title = {str(item["title"]): item for item in lectures}
    groups = [(number, by_title[GROUP_TITLE.format(number=number)]) for number in GROUP_BURSTS if GROUP_TITLE.format(number=number) in by_title]

    ai_available = True
    result["groups"] = []
    for number, lecture in groups:
        lecture_id = str(lecture["lecture_id"])
        summary = await api(client, "GET", f"/api/v1/lectures/{lecture_id}/summary", headers=headers)
        listing = await api(client, "GET", f"/api/v1/lectures/{lecture_id}/materials", headers=headers)
        entry: dict[str, Any] = {
            "number": number,
            "lecture_id": lecture_id,
            "status": lecture["status"],
            "accepted_signals": summary.get("accepted_signals"),
            "peak_active_participants": summary.get("peak_active_participants"),
            "clusters": len(summary.get("clusters", [])),
            "minutes_with_signals": sum(1 for bucket in summary.get("timeline", []) if bucket.get("signals")),
            "materials": [f"{item['filename']}: {item['status']}, {item['page_count']} pages" for item in listing.get("materials", [])],
            "summary_url": f"{APP_URL}/summary/{lecture_id}",
            "brief_url": f"{APP_URL}/brief/{lecture_id}",
        }
        if live_stats and lecture_id in live_stats:
            entry.update(live_stats[lecture_id])
        if lecture["status"] == "ended" and ai_available:
            try:
                entry.update(await review_insights(client, headers, number, lecture_id))
            except AIUnavailable:
                ai_available = False
        result["groups"].append(entry)
    result["ai"] = (
        "available"
        if ai_available
        else "unavailable: no LLM provider is configured (AXIOM_LLM_PROVIDER=disabled); "
        "configure one, then run `python scripts/seed_test_data.py finish`"
    )

    if joins and ai_available and groups:
        first = str(groups[0][1]["lecture_id"])
        replay_headers = {"X-Replay-Token": joins[first][0]["replay_token"]}
        try:
            body = {"lecture_id": first, "flagged_offsets_ms": [62_000, 101_000]}
            replay = await api(client, "POST", "/api/v1/replay/start", headers=replay_headers, json=body)
            check: dict[str, Any] = {"replay_source": replay.get("source"), "moments": len(replay.get("moments", []))}
            if replay.get("moments"):
                moment = replay["moments"][0]["moment_id"]
                body = {"lecture_id": first, "moments": [{"moment_id": moment, "outcome": "unclear"}]}
                cards = await api(client, "POST", "/api/v1/gapcards/generate", headers=replay_headers, json=body)
                text = json.dumps(cards, ensure_ascii=False)
                check.update(
                    gapcards=len(cards.get("cards", [])),
                    gapcards_source=cards.get("source"),
                    document_quotes=text.count('"document_quote"'),
                    transcript_quotes=text.count('"transcript_quote"'),
                )
            result["replay_check_group_1"] = check
        except AIUnavailable:
            result["replay_check_group_1"] = "ai_unavailable"

    cohort = await api(client, "GET", f"/api/v1/courses/{course_id}/cohort-memory", headers=headers)
    result["cohort"] = {
        "concepts": len(cohort.get("concepts", [])),
        "structural_gaps": len(cohort.get("structural_gaps", [])),
        "statuses": dict(Counter(str(item.get("status")) for item in cohort.get("concepts", []))),
    }

    if groups:
        first = str(groups[0][1]["lecture_id"])
        # Whitelisting needs real approvals and 30 days of observation, so it is not seeded.
        items = await api(client, "GET", f"/api/v1/lectures/{first}/concept-autonomy", headers=headers)
        result["autonomy"] = {
            "concepts": len(items),
            "modes": dict(Counter(str(item["mode"]) for item in items)),
            "url": f"{APP_URL}/settings/autonomy/{first}",
        }

    for key, title in (("live_test", LIVE_TEST_TITLE), ("empty", EMPTY_TITLE)):
        if title in by_title:
            lecture = by_title[title]
            result[key] = {
                "lecture_id": str(lecture["lecture_id"]),
                "title": title,
                "status": lecture["status"],
                "join_code": lecture["join_code"],
                "join_url": f"{APP_URL}/join/{lecture['join_code']}",
                "professor_url": f"{APP_URL}/p/{lecture['lecture_id']}",
            }

    RESULT.parent.mkdir(parents=True, exist_ok=True)
    RESULT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    print(f"written to {RESULT.relative_to(ROOT)}")


async def finish_command(args: argparse.Namespace) -> None:
    async with httpx.AsyncClient(base_url=args.base_url, timeout=180) as client:
        token = await login(client, invite_code(args.invite))
        headers = {"Authorization": f"Bearer {token}"}
        course_id = args.course_id or await latest_course_id(client, headers)
        await finish(client, headers, course_id)


async def crowd(args: argparse.Namespace) -> None:
    rng = random.Random(args.seed)  # noqa: S311 - signal timing, not security
    async with httpx.AsyncClient(base_url=args.base_url, timeout=60) as client:
        token = await login(client, invite_code(args.invite))
        headers = {"Authorization": f"Bearer {token}"}
        path = f"/api/v1/lectures/{args.lecture_id}"
        deadline = time.monotonic() + args.wait_minutes * 60
        lecture = await api(client, "GET", path, headers=headers)
        print(f"waiting for '{lecture['title']}' to start (status {lecture['status']})", flush=True)
        while lecture["status"] != "live":
            if lecture["status"] == "ended" or time.monotonic() > deadline:
                print(f"stopped: lecture status {lecture['status']}")
                return
            await asyncio.sleep(3)
            lecture = await api(client, "GET", path, headers=headers)
        joins = await join_students(client, lecture["join_code"], args.students)
        lecture = await api(client, "GET", path, headers=headers)
        loop = asyncio.get_running_loop()
        t0 = loop.time() - int(lecture["offset_ms"]) / 1000
        elapsed = loop.time() - t0
        bursts = [(start, count) for start, count in CROWD_BURSTS if start > elapsed + 3]
        plans = plan_signals(args.students, bursts, BACKGROUND_SIGNALS, CROWD_SECONDS, rng)
        plans = [[at for at in plan if at > elapsed + 1] for plan in plans]
        print(f"{args.students} synthetic students joined at {elapsed:.0f} s; staying until {CROWD_SECONDS} s", flush=True)
        stats: Counter[str] = Counter()
        await asyncio.gather(
            *[
                run_student(args.ws_url, str(args.lecture_id), join["signal_token"], plan, t0, t0 + CROWD_SECONDS, stats)
                for join, plan in zip(joins, plans, strict=True)
            ]
        )
        print(json.dumps(dict(stats), indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", nargs="?", default="seed", choices=["seed", "crowd", "finish"])
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--ws-url", default="ws://127.0.0.1:8000/ws")
    parser.add_argument("--invite", default=None, help="professor invite code (default: SEED_PROFESSOR_INVITE_CODE)")
    parser.add_argument("--seed", type=int, default=2026, help="random seed for signal timing")
    parser.add_argument("--lecture-id", help="crowd: the lecture to join")
    parser.add_argument("--course-id", help="finish: the test course (default: the latest one)")
    parser.add_argument("--students", type=int, default=15, help="crowd: number of synthetic students")
    parser.add_argument("--wait-minutes", type=float, default=180, help="crowd: how long to wait for the start")
    args = parser.parse_args()
    if args.command == "crowd":
        if not args.lecture_id:
            parser.error("crowd needs --lecture-id")
        asyncio.run(crowd(args))
    elif args.command == "finish":
        asyncio.run(finish_command(args))
    else:
        asyncio.run(seed(args))


if __name__ == "__main__":
    main()
