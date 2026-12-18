# Lecture Deletion and Materials Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A professor can permanently delete an ended lecture, students' devices erase their local copy of it, and the "My materials" table no longer spills text between columns.

**Architecture:** `DELETE /api/v1/lectures/{id}` removes the row and relies on existing `ON DELETE CASCADE`. A public `GET /api/v1/student/lectures/{id}/availability` lets each device ask about each locally stored lecture; only an explicit `available: false` erases local data.

**Tech Stack:** FastAPI + asyncpg + Redis, Next.js (App Router) + IndexedDB (`idb`), pytest, vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-lecture-deletion-design.md`

## Global Constraints

- Only lectures with status `ended` can be deleted; `scheduled`/`live`/`paused` → 409. Missing or not owned → 404.
- Hard delete. No new migration, no archive/undo.
- Student erasure only on explicit `available === false`; network errors, non-2xx and malformed answers erase nothing.
- One availability request per lecture, no token, no batch endpoint, no student identity, no per-device logging.
- Never claim instant removal on all devices.
- API changes are additive; regenerate contracts (`python scripts/export_schemas.py`, `cd frontend && pnpm contracts`), never hand-edit `types.gen.ts`.
- Every new UI string in EN, RU and KK.
- Commits: Conventional Commits, ending `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not stage `frontend/AGENTS.md`.

## Review Focus

- A backend without the new endpoint (stale Docker image) answers 404 → device must keep all data (test in Task 3).
- A 200 answer whose body is not exactly `{available: false}` (missing field, string `"false"`, HTML) → keep data (test in Task 3).
- Lecture already deleted in another tab: professor confirms again, gets 404 → row disappears, no error (test in Task 2).
- A material upload still queued for the deleted lecture → its row goes with the lecture (test in Task 1).
- Another professor's ended lecture → 404 and the lecture survives (test in Task 1).

## Test environment

Backend tests need Postgres with pgvector on `55432` and Redis; no venv exists yet.

```bash
docker run -d --name daris-test-db -e POSTGRES_USER=daris -e POSTGRES_PASSWORD=daris -e POSTGRES_DB=daris_test -p 55432:5432 pgvector/pgvector:pg16
cd backend && python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"
export TEST_REDIS_URL=redis://127.0.0.1:6380/15   # Compose Redis
```

Remove `daris-test-db` when finished (`docker rm -f daris-test-db`).

---

### Task 1: Backend — delete and availability

**Files:**
- Modify: `backend/app/services/lectures.py`, `backend/app/api/v1/lectures.py`, `backend/app/api/v1/router.py`, `backend/app/schemas/lectures.py`, `backend/app/services/rate_limit.py`, `backend/app/config.py`, `scripts/export_schemas.py` (fixtures)
- Create: `backend/app/api/v1/student.py`
- Test: `backend/tests/integration/test_lecture_deletion.py`
- Regenerate: `docs/contracts/**`, `frontend/src/lib/api/types.gen.ts`

**Interfaces — Produces:**
- `LectureService.delete(lecture_id: UUID, professor_id: UUID) -> None`
- `LectureService.exists(lecture_id: UUID) -> bool`
- `DELETE /api/v1/lectures/{lecture_id}` → 204
- `class LectureAvailability(ApiModel): lecture_id: UUID; available: bool`
- `GET /api/v1/student/lectures/{lecture_id}/availability` → `LectureAvailability`
- `RateLimiter.enforce_availability(ip_address: str) -> None` (key prefix `daris:rl:availability:`), setting `rate_limit_availability_per_minute: int = Field(default=300, ge=1, le=10_000)`

- [ ] **Step 1: Write failing tests** using the existing `async_app`, `make_lecture`, `login` fixtures/helpers in `backend/tests/conftest.py`. Get the logged-in professor's id from any lecture they create, or select it from `professors`.

```python
async def test_owner_deletes_ended_lecture_and_dependents(...):
    assert response.status_code == 204
    assert await ctx.db.fetchval("SELECT count(*) FROM lectures WHERE id=$1", lid) == 0
    assert await ctx.db.fetchval("SELECT count(*) FROM materials WHERE lecture_id=$1", lid) == 0   # seeded 'queued' row
    assert (await http.get(f"/api/v1/lectures/{lid}", headers=auth)).status_code == 404

@pytest.mark.parametrize("status", ["scheduled", "live", "paused"])
async def test_unfinished_lecture_cannot_be_deleted(...):
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "LECTURE_NOT_ENDED"
    # row still there

async def test_other_professors_lecture_is_not_found(...):   # 404, row still there
async def test_delete_requires_professor_session(...):        # 401
async def test_availability_true_then_false(...):
    assert (await http.get(url)).json() == {"lecture_id": str(lid), "available": True}
    # delete, then
    assert (await http.get(url)).json() == {"lecture_id": str(lid), "available": False}
```

- [ ] **Step 2: Run** `cd backend && .venv/bin/pytest tests/integration/test_lecture_deletion.py -q` — expect failures (405/404).
- [ ] **Step 3: Implement** the interfaces above. `delete` calls `get_owned` first (404), raises `AppError(409, "LECTURE_NOT_ENDED", "Only a finished lecture can be deleted.")`, then `DELETE ... WHERE id=$1 AND professor_id=$2 AND status='ended'`. The availability route rate-limits with `client_ip(request)` and needs no auth. Register `student.router` in `router.py`. Add fixtures for both endpoints in `scripts/export_schemas.py`, following its existing REST fixtures.
- [ ] **Step 4: Run** the same command (PASS), then `.venv/bin/pytest -q && .venv/bin/ruff check app tests && .venv/bin/mypy app`.
- [ ] **Step 5: Regenerate contracts**: `backend/.venv/bin/python scripts/export_schemas.py && (cd frontend && pnpm contracts)`.
- [ ] **Step 6: Commit** `feat(api): delete ended lectures and report lecture availability`.

### Task 2: Professor UI — delete an ended lecture

**Files:**
- Create: `frontend/src/features/professor/delete-lecture-dialog.tsx`
- Modify: `frontend/src/lib/api/client.ts`, `frontend/src/features/professor/professor-home-screen.tsx` (`LectureTable`), `frontend/src/features/courses/course-screen.tsx`, `frontend/src/lib/i18n/shell.ts`
- Test: `frontend/src/features/professor/professor-home-screen.test.tsx`

**Interfaces:**
- Consumes: `DELETE /api/v1/lectures/{id}`.
- Produces: `api.deleteLecture(token: string, lectureId: string): Promise<void>`; `DeleteLectureDialog({ lecture: Lecture | null, onClose: () => void, onDeleted: (lectureId: string) => void })` (gets the token from `useProfessorSession().requireSession()`, renders `Dialog` like the student one in `learning-library.tsx`, shows title, date, course).

Strings (EN / RU / KK):

| key | EN | RU | KK |
|---|---|---|---|
| `lectures.more` | More actions for “{title}” | Действия для «{title}» | «{title}» әрекеттері |
| `lectures.delete` | Delete lecture | Удалить лекцию | Дәрісті жою |
| `lectures.delete.title` | Delete this lecture? | Удалить эту лекцию? | Бұл дәрісті жою керек пе? |
| `lectures.delete.body` | Its results, transcript and materials are erased, and it disappears from students' devices the next time they open their materials. This cannot be undone. | Результаты, транскрипт и материалы будут стёрты, а у студентов лекция пропадёт, когда они в следующий раз откроют свои материалы. Отменить это нельзя. | Нәтижелері, транскрипті мен материалдары өшіріледі, ал студенттердің құрылғысынан дәріс олар материалдарын келесі ашқанда жойылады. Мұны қайтару мүмкін емес. |
| `lectures.delete.keep` | Keep | Оставить | Қалдыру |
| `lectures.delete.confirm` | Delete | Удалить | Жою |
| `lectures.delete.done` | Lecture deleted | Лекция удалена | Дәріс жойылды |
| `lectures.delete.failed` | The lecture was not deleted. Try again. | Лекция не удалена. Попробуйте ещё раз. | Дәріс жойылмады. Қайталап көріңіз. |

- [ ] **Step 1: Write failing tests** (follow the file's existing API mocking):

```tsx
it("offers delete only for ended lectures")            // ⋯ button for the ended row, none for live/scheduled
it("deletes after confirmation and drops the row")     // api.deleteLecture called once with the id; title gone
it("keeps the lecture when cancelled")                 // deleteLecture not called
it("treats 404 as already deleted")                    // ApiError(404) → row gone, no error toast
it("keeps the row and reports failure on a network error")  // ApiError(0) → row stays, lectures.delete.failed
```

- [ ] **Step 2: Run** `cd frontend && pnpm test professor-home-screen` — expect FAIL.
- [ ] **Step 3: Implement.** Menu is `RowMenu` with one `tone: "danger"` item, next to the existing button, ended lectures only. Home drops the lecture from local state; course screen calls `reload()`. A 401 goes to `handleUnauthorized`. Disable both dialog buttons while busy.
- [ ] **Step 4: Run** `pnpm test && pnpm lint && pnpm typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(frontend): delete ended lectures from the professor lists`.

### Task 3: Student devices — prune deleted lectures

**Files:**
- Create: `frontend/src/lib/storage/prune.ts`, `frontend/src/lib/hooks/use-pruned-lecture.ts`, `frontend/src/lib/storage/prune.test.ts`
- Modify: `frontend/src/lib/api/client.ts`, `frontend/src/features/library/learning-library.tsx`, `frontend/src/features/replay/replay-screen.tsx`, `frontend/src/features/gapcards/gapcards-screen.tsx`, the screen behind `frontend/src/app/(post)/materials/cards/page.tsx`, `frontend/src/lib/i18n/study.ts`
- Test: also `frontend/src/features/library/learning-library.test.tsx`

**Interfaces:**
- Consumes: the availability endpoint; `getSession`, `forgetLecture` from `lib/storage/db`.
- Produces: `api.lectureAvailability(lectureId: string): Promise<LectureAvailability>`; `pruneDeletedLectures(lectureIds: string[]): Promise<{ lectureId: string; title: string }[]>`; `usePrunedLecture(lectureId: string): void` (on removal: toast, `router.replace("/materials")`).

String `study.lib.deletedByLecturer`: EN `“{title}” was deleted by the lecturer and removed from this device.` · RU `Преподаватель удалил лекцию «{title}», она убрана с этого устройства.` · KK `Оқытушы «{title}» дәрісін жойды, ол осы құрылғыдан алынды.`

- [ ] **Step 1: Write failing tests** in `prune.test.ts` (stub `api.lectureAvailability`, real fake IndexedDB as in the library test):

```ts
it("forgets the lecture and its cards on available: false")   // returns [{lectureId, title}]; session and cards gone
it.each([
  ["available: true", resolve({ available: true })],
  ["network error", reject(new ApiError(0, "NETWORK_ERROR", ""))],
  ["404 from a backend without the endpoint", reject(new ApiError(404, "HTTP_ERROR", ""))],
  ["missing field", resolve({})],
  ["string false", resolve({ available: "false" })],
])("keeps local data: %s")                                     // returns []; session still there
it("checks each lecture separately")                           // two ids → two calls, only the deleted one removed
```

And in the library test: a deleted lecture's row disappears and `study.lib.deletedByLecturer` is shown; rows render before the check resolves (never-resolving stub).

- [ ] **Step 2: Run** `pnpm test prune learning-library` — expect FAIL.
- [ ] **Step 3: Implement.** `pruneDeletedLectures` asks sequentially, swallows errors per lecture, tests `answer.available === false`, reads the title from the session before `forgetLecture`, and reports only lectures actually removed. Library: render local rows first, then prune, then re-read. Cards page does the same. Replay and gapcards screens call `usePrunedLecture`. Existing tests of these screens may need the new API stubbed.
- [ ] **Step 4: Run** `pnpm test && pnpm lint && pnpm typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(frontend): remove lectures deleted by the lecturer from student devices`.

### Task 4: Materials table columns, verification, docs

**Files:**
- Modify: `frontend/src/features/library/learning-library.tsx` (column widths and two spans), `docs/BUILD_LOG.md`

- [ ] **Step 1: Write a browser check** in the scratchpad: seed IndexedDB (4 lectures, moments, one closed), open `/materials` at 1024, 1280, 1440 px in `ru`, `kk`, `en` (`localStorage["daris.locale"]`), and report every `td` descendant whose right edge passes its cell's right edge. Run against the current build; expect violations at 1024 `ru`.
- [ ] **Step 2: Change** widths to lecture 25 %, moments 20 %, cards 8 %, review 17 % (date 14 %, actions 16 % unchanged); remove `whitespace-nowrap` from the "reviewed" and "until" spans.
- [ ] **Step 3: Rebuild** `docker compose up --build -d`, wait for healthy, re-run the check — expect no violations; look at the screenshots.
- [ ] **Step 4: End-to-end on the rebuilt stack**: join a lecture as a student, end it, delete it as professor, reload `/materials` → row gone, notice shown.
- [ ] **Step 5: Run** the full AGENTS.md list: `ruff check app tests`, `mypy app`, `pytest -q`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`. Record the actual output in `docs/BUILD_LOG.md`, including that student removal happens on next visit, not instantly.
- [ ] **Step 6: Commit** `fix(frontend): keep materials table text inside its columns` (include the BUILD_LOG entry), then remove `daris-test-db`.
