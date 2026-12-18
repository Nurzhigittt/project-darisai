# Lecture deletion and the materials table — short design

Date: 2026-12-18 · Branch: `feat/design-polish`

## Intent

1. A professor can remove finished lectures (mostly E2E/test lectures cluttering "Recent lectures").
2. When a lecture is deleted, it also disappears from every student's "My materials" — the student's local signals, review progress and cards for it are erased, not left pointing at a lecture that no longer opens.
3. In "My materials", the secondary lines in "Marked moments" and "Review" stop spilling into neighbouring columns.

## Goals

- `DELETE /api/v1/lectures/{lecture_id}` for the owning professor; **only lectures with status `ended`** can be deleted (`scheduled`, `live`, `paused` → 409). Not owned / missing → 404.
- Hard delete: the `lectures` row; every lecture table already cascades (`ON DELETE CASCADE`), uploaded originals are swept by the existing worker purge. Redis keys are TTL-scoped and left to expire.
- Professor UI: a "⋯" row menu with "Delete lecture" on the home "Recent lectures" table and on the course page, shown only for ended lectures; a confirmation dialog (same pattern as the student's delete dialog) naming the lecture, its date and what is lost, including that students lose it too.
- Student side: a public `GET /api/v1/student/lectures/{lecture_id}/availability` → `{ lecture_id, available }`. "My materials" (and the per-lecture materials/replay pages) check each locally stored lecture with one request per lecture, no token sent. Only an explicit `available: false` erases the lecture locally (`forgetLecture`); network errors, non-2xx and malformed answers erase nothing. A toast names the removed lecture(s).
- Materials table: rebalance column widths (lecture 30→25 %, moments 17→20 %, cards 9→8 %, review 14→17 %) and let the "N of M reviewed" and "until …" lines wrap inside their cell instead of `whitespace-nowrap` overflow.

## Non-goals / anti-goals

- No archive/hide/undo. No deleting live, paused or scheduled lectures.
- No push to devices: removal happens on a student's device the next time it opens "My materials" or that lecture's page while online. Docs must say this; never claim instant removal everywhere.
- No batch availability request (it would let the server link one device's lectures together).
- No student identity, no logging of lecture ids per device.

## Approaches considered (for the student side)

- **A. Explicit availability endpoint — chosen.** Deletion is only ever triggered by a positive "not available" answer, per lecture, without tokens.
- B. Reuse `GET /join/{code}/preview` 404 — rejected: deletion inferred from an error (a proxy 404 would wipe live lectures) and join codes can be reissued.
- C. WebSocket "lecture deleted" event — rejected as the main path: reaches only currently connected students.

## Constraints

- Contracts regenerated (`scripts/export_schemas.py`, `pnpm contracts`), fixtures added for both endpoints.
- EN/RU/KK strings for the menu, dialog, toasts and the "only ended lectures" rule.
- Rate limit the public availability endpoint like other public routes; payload is an id in the path only.
- Tests: backend (owner-only, ended-only, cascade, availability true/false), frontend (menu visibility, dialog, pruning only on explicit `false`, offline keeps data).
- Images rebuilt with `docker compose up --build` to see it in the running stack.
