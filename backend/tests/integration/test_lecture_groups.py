from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from tests.integration.test_api_workflow import login


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _group(client: TestClient, token: str, label: str) -> dict:
    response = client.post("/api/v1/groups", headers=_auth(token), json={"label": label})
    assert response.status_code == 201, response.text
    return response.json()


def _course_id(client: TestClient, token: str) -> str:
    return client.get("/api/v1/courses", headers=_auth(token)).json()[0]["id"]


def _lecture(client: TestClient, token: str, **extra: object) -> dict:
    response = client.post(
        "/api/v1/lectures",
        headers=_auth(token),
        json={
            "course_id": _course_id(client, token),
            "title": f"Groups lecture {uuid.uuid4().hex[:6]}",
            "language": "ru",
            **extra,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _hello(ws, lecture_id: str, signal_token: str) -> dict:
    ws.send_json(
        {
            "v": 1,
            "type": "hello",
            "msg_id": str(uuid.uuid4()),
            "ts": "2026-11-25T00:00:00Z",
            "lecture_id": lecture_id,
            "payload": {"role": "student", "signal_token": signal_token},
        }
    )
    return ws.receive_json()


def test_groups_are_created_once_per_label_and_listed(client: TestClient) -> None:
    token = login(client)
    label = f"IS-{uuid.uuid4().hex[:4]}"
    first = _group(client, token, f"  {label} ")
    again = _group(client, token, label)
    assert first["label"] == label
    assert again["id"] == first["id"]

    listed = client.get("/api/v1/groups", headers=_auth(token))
    assert listed.status_code == 200
    mine = next(item for item in listed.json() if item["id"] == first["id"])
    assert mine["lecture_count"] == 0

    blank = client.post("/api/v1/groups", headers=_auth(token), json={"label": "   "})
    assert blank.status_code == 422


def test_one_lecture_for_several_groups_and_student_picks_one(client: TestClient) -> None:
    token = login(client)
    first = _group(client, token, f"A-{uuid.uuid4().hex[:4]}")
    second = _group(client, token, f"B-{uuid.uuid4().hex[:4]}")
    closes = (datetime.now(UTC) + timedelta(days=3)).replace(microsecond=0)
    lecture = _lecture(
        client,
        token,
        group_ids=[first["id"], second["id"], first["id"]],
        replay_closes_at=closes.isoformat(),
    )
    assert [group["id"] for group in lecture["groups"]] == [first["id"], second["id"]]
    assert datetime.fromisoformat(lecture["replay_closes_at"]) == closes

    listed = client.get("/api/v1/lectures", headers=_auth(token)).json()
    assert (
        next(item for item in listed if item["lecture_id"] == lecture["lecture_id"])["groups"]
        == lecture["groups"]
    )

    preview = client.get(f"/api/v1/join/{lecture['join_code']}/preview").json()
    assert [group["label"] for group in preview["lecture"]["groups"]] == [
        first["label"],
        second["label"],
    ]

    missing = client.post("/api/v1/join", json={"join_code": lecture["join_code"]})
    assert missing.status_code == 422
    assert missing.json()["error"]["code"] == "GROUP_REQUIRED"

    wrong = client.post(
        "/api/v1/join",
        json={"join_code": lecture["join_code"], "group_id": str(uuid.uuid4())},
    )
    assert wrong.status_code == 422
    assert wrong.json()["error"]["code"] == "GROUP_NOT_FOUND"

    joined = client.post(
        "/api/v1/join",
        json={"join_code": lecture["join_code"], "group_id": second["id"]},
    )
    assert joined.status_code == 200, joined.text
    body = joined.json()
    assert body["group"] == {"id": second["id"], "label": second["label"]}
    # The review stays open until the professor's closing time, not the default lifetime.
    replay_expiry = datetime.fromisoformat(body["replay_token_expires_at"])
    assert abs((replay_expiry - closes).total_seconds()) < 5


def test_single_group_is_chosen_for_the_student(client: TestClient) -> None:
    token = login(client)
    only = _group(client, token, f"C-{uuid.uuid4().hex[:4]}")
    lecture = _lecture(client, token, group_ids=[only["id"]])
    joined = client.post("/api/v1/join", json={"join_code": lecture["join_code"]})
    assert joined.status_code == 200, joined.text
    assert joined.json()["group"]["id"] == only["id"]


def test_lecture_without_groups_joins_as_before(client: TestClient) -> None:
    token = login(client)
    lecture = _lecture(client, token)
    assert lecture["groups"] == []
    assert lecture["replay_closes_at"] is None
    joined = client.post("/api/v1/join", json={"join_code": lecture["join_code"]})
    assert joined.status_code == 200
    assert joined.json()["group"] is None


def test_groups_change_only_before_start(client: TestClient) -> None:
    token = login(client)
    first = _group(client, token, f"D-{uuid.uuid4().hex[:4]}")
    second = _group(client, token, f"E-{uuid.uuid4().hex[:4]}")
    lecture = _lecture(client, token, group_ids=[first["id"]])
    url = f"/api/v1/lectures/{lecture['lecture_id']}/groups"

    changed = client.put(url, headers=_auth(token), json={"group_ids": [second["id"], first["id"]]})
    assert changed.status_code == 200, changed.text
    assert [group["id"] for group in changed.json()["groups"]] == [second["id"], first["id"]]

    client.post(
        f"/api/v1/lectures/{lecture['lecture_id']}/control",
        headers=_auth(token),
        json={"action": "start"},
    )
    locked = client.put(url, headers=_auth(token), json={"group_ids": [first["id"]]})
    assert locked.status_code == 409
    assert locked.json()["error"]["code"] == "GROUPS_LOCKED"


def test_unknown_group_and_bad_review_time_are_rejected(client: TestClient) -> None:
    token = login(client)
    unknown = client.post(
        "/api/v1/lectures",
        headers=_auth(token),
        json={
            "course_id": _course_id(client, token),
            "title": "Unknown group",
            "group_ids": [str(uuid.uuid4())],
        },
    )
    assert unknown.status_code == 404

    past = client.post(
        "/api/v1/lectures",
        headers=_auth(token),
        json={
            "course_id": _course_id(client, token),
            "title": "Past review",
            "replay_closes_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
        },
    )
    assert past.status_code == 422

    too_long = client.post(
        "/api/v1/lectures",
        headers=_auth(token),
        json={
            "course_id": _course_id(client, token),
            "title": "Long review",
            "replay_closes_at": (datetime.now(UTC) + timedelta(days=90)).isoformat(),
        },
    )
    assert too_long.status_code == 422


def test_signals_are_counted_per_group_and_small_groups_stay_hidden(
    client: TestClient,
) -> None:
    token = login(client)
    big = _group(client, token, f"F-{uuid.uuid4().hex[:4]}")
    small = _group(client, token, f"G-{uuid.uuid4().hex[:4]}")
    lecture = _lecture(client, token, group_ids=[big["id"], small["id"]])
    lecture_id = lecture["lecture_id"]

    tokens = [
        client.post(
            "/api/v1/join",
            json={"join_code": lecture["join_code"], "group_id": group_id},
        ).json()["signal_token"]
        for group_id in (big["id"], big["id"], big["id"], small["id"])
    ]
    client.post(
        f"/api/v1/lectures/{lecture_id}/control",
        headers=_auth(token),
        json={"action": "start"},
    )
    for signal_token in tokens:
        with client.websocket_connect("/ws") as ws:
            assert _hello(ws, lecture_id, signal_token)["type"] == "hello_ok"
            ws.send_json(
                {
                    "v": 1,
                    "type": "student_signal",
                    "msg_id": str(uuid.uuid4()),
                    "ts": "2026-11-25T00:00:00Z",
                    "lecture_id": lecture_id,
                    "payload": {"client_seq": 1, "kind": "lost"},
                }
            )
            while True:
                message = ws.receive_json()
                if message["type"] == "signal_ack":
                    assert message["payload"]["accepted"] is True
                    break

    client.post(
        f"/api/v1/lectures/{lecture_id}/control",
        headers=_auth(token),
        json={"action": "end"},
    )
    summary = client.get(f"/api/v1/lectures/{lecture_id}/summary", headers=_auth(token))
    assert summary.status_code == 200, summary.text
    groups = {group["group_id"]: group for group in summary.json()["groups"]}
    assert groups[big["id"]]["accepted_signals"] == 3
    assert groups[big["id"]]["unique_participants"] == 3
    # One student alone in a group must not be singled out.
    assert groups[small["id"]]["accepted_signals"] is None
    assert groups[small["id"]]["unique_participants"] is None
