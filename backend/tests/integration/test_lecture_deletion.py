from __future__ import annotations

import secrets
from uuid import UUID, uuid4

import pytest


async def _professor(http) -> tuple[dict[str, str], UUID]:
    response = await http.post(
        "/api/v1/auth/professor", json={"invite_code": "TEST-INVITE-CODE"}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, UUID(body["professor"]["id"])


async def _exists(ctx, lecture_id: UUID) -> bool:
    count = await ctx.db.fetchval("SELECT count(*) FROM lectures WHERE id = $1", lecture_id)
    return count == 1


async def test_owner_deletes_ended_lecture_and_dependents(async_app, make_lecture) -> None:
    http, ctx = async_app
    auth, professor_id = await _professor(http)
    lecture = await make_lecture(professor_id=professor_id)
    await ctx.db.execute(
        """
        INSERT INTO materials
            (lecture_id, kind, original_filename, mime_type, size_bytes, sha256, storage_key)
        VALUES ($1, 'pdf', 'a.pdf', 'application/pdf', 10, $2, $3)
        """,
        lecture.id,
        secrets.token_hex(32),
        f"{uuid4().hex}.pdf",
    )

    response = await http.delete(f"/api/v1/lectures/{lecture.id}", headers=auth)

    assert response.status_code == 204, response.text
    assert not await _exists(ctx, lecture.id)
    assert (
        await ctx.db.fetchval(
            "SELECT count(*) FROM materials WHERE lecture_id = $1", lecture.id
        )
        == 0
    )
    assert (await http.get(f"/api/v1/lectures/{lecture.id}", headers=auth)).status_code == 404


@pytest.mark.parametrize("status", ["scheduled", "live", "paused"])
async def test_unfinished_lecture_cannot_be_deleted(async_app, make_lecture, status) -> None:
    http, ctx = async_app
    auth, professor_id = await _professor(http)
    lecture = await make_lecture(professor_id=professor_id, status=status)

    response = await http.delete(f"/api/v1/lectures/{lecture.id}", headers=auth)

    assert response.status_code == 409, response.text
    assert response.json()["error"]["code"] == "LECTURE_NOT_ENDED"
    assert await _exists(ctx, lecture.id)


async def test_other_professors_lecture_is_not_found(async_app, make_lecture) -> None:
    http, ctx = async_app
    auth, _ = await _professor(http)
    lecture = await make_lecture()

    response = await http.delete(f"/api/v1/lectures/{lecture.id}", headers=auth)

    assert response.status_code == 404, response.text
    assert await _exists(ctx, lecture.id)


async def test_delete_requires_professor_session(async_app, make_lecture) -> None:
    http, ctx = async_app
    lecture = await make_lecture()

    response = await http.delete(f"/api/v1/lectures/{lecture.id}")

    assert response.status_code == 401, response.text
    assert await _exists(ctx, lecture.id)


async def test_availability_true_then_false(async_app, make_lecture) -> None:
    http, _ = async_app
    auth, professor_id = await _professor(http)
    lecture = await make_lecture(professor_id=professor_id)
    url = f"/api/v1/student/lectures/{lecture.id}/availability"

    before = await http.get(url)
    assert before.status_code == 200, before.text
    assert before.json() == {"lecture_id": str(lecture.id), "available": True}

    assert (
        await http.delete(f"/api/v1/lectures/{lecture.id}", headers=auth)
    ).status_code == 204

    assert (await http.get(url)).json() == {"lecture_id": str(lecture.id), "available": False}


async def test_deleting_a_lecture_keeps_its_group(async_app, make_lecture) -> None:
    http, ctx = async_app
    auth, professor_id = await _professor(http)
    lecture = await make_lecture(professor_id=professor_id)
    group = (
        await http.post("/api/v1/groups", headers=auth, json={"label": f"G-{uuid4().hex[:6]}"})
    ).json()
    await ctx.db.execute(
        "INSERT INTO lecture_groups (lecture_id, group_id) VALUES ($1, $2::uuid)",
        lecture.id,
        group["id"],
    )

    response = await http.delete(f"/api/v1/lectures/{lecture.id}", headers=auth)

    assert response.status_code == 204, response.text
    listed = (await http.get("/api/v1/groups", headers=auth)).json()
    assert next(item for item in listed if item["id"] == group["id"])["lecture_count"] == 0
