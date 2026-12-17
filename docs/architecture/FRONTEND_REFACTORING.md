# Frontend refactoring (Roadmap Stage 1.5)

Branch `refactor/frontend-hooks`. The goal was to keep every screen, API call, message and
dictionary key as it was, and to move the logic that had been copied from screen to screen into
a few tested hooks. No backend, contract or AI pipeline change belongs to this work.

## Why

Session, request and offline handling was copied between screens, and the copies had drifted. The
presentation screen, for example, redirected on a 401 without ending the stored session while every
other screen ended it. The riskiest copy — binding loaded data to one account, aborting requests and
reconciling a new login — existed twice, about 90 lines each, in BriefNext and Autonomy.

## Audit: what was duplicated

| Concern | Copies before the refactoring |
| --- | --- |
| Professor session: read the token, redirect to `/login`, clear on 401, sign out | professor home (two 401 branches and sign-out), lecture summary, presentation (no clear), professor live (three places), BriefNext, Autonomy, course memory |
| Account binding and reconciliation (token ref, revision counter, `storage` listener, "did the account change?" check after every `await`) | BriefNext and Autonomy (identical), course memory (its own variant) |
| Request lifecycle (mounted flag, `AbortController`s, "is this response still current?") | BriefNext and Autonomy (two controllers each), course memory, GapCards, Replay |
| Loading one resource (`loading` / `error` / `data` plus a `cancelled` flag) | lecture summary, presentation, privacy, status |
| Offline state (`navigator.onLine` and two listeners in an effect) | BriefNext, Autonomy, course memory, GapCards, Replay, join, Handoff (seven copies) |
| Token expiry checks | Replay (`validAccess`), GapCards (twice), student lecture (twice, signal token) |
| "Uncertain outcome" after a mutation | BriefNext, Autonomy, Replay (three slightly different predicates) |

## Shared building blocks

Everything lives under `frontend/src/lib/`.

| Export | File | What it does |
| --- | --- | --- |
| `useOnlineStatus()`, `isBrowserOnline()` | `hooks/use-online-status.ts` | Offline state through `useSyncExternalStore`. The server snapshot is "online", as the screens used to start with `offline = false`. `isBrowserOnline()` is for point-in-time checks inside effects. |
| `useRequestLifecycle()` | `hooks/use-request-lifecycle.ts` | A stable `{ begin(slot), release(slot, request), abortAll(), isLive(request) }`. A request is live while the screen is mounted and the request is not aborted. Every request is aborted on unmount. |
| `useProfessorSession()` | `hooks/use-professor-session.ts` | `requireSession()` (redirects to `/login` when missing), `expireSession()`, `handleUnauthorized(error)` (true when it handled a 401), `signOut(destination)`. |
| `useProtectedProfessorSession({ requests, reset })` | `hooks/use-professor-session.ts` | Binds loaded data to one account. `acquire()` before a read, `current()` before a change, `isCurrent(request, session)` after every `await`, `handleUnauthorized`, `revision` to re-run the load effect. A different token, here or in another tab, resets the screen and reloads under the new account; a missing session expires the screen. |
| `useApiResource(load, { onSuccess, handleError })`, `SKIP_REQUEST` | `hooks/use-api-resource.ts` | `{ data, loading, error, reload }`. The result of a superseded or unmounted request is dropped. Only a new `load` identity reloads; the callbacks need no memoization. |
| `isUnauthorized`, `isNetworkError`, `isUncertainOutcome(error, { invalidResponse })` | `api/errors.ts` | Error predicates. `invalidResponse: true` also treats an unreadable body as uncertain (BriefNext does; Autonomy and Replay do not). |
| `hasValidReplayAccess`, `isSignalTokenExpired` | `storage/access.ts` | Expiry checks for the temporary student tokens. An unreadable replay expiry counts as expired; an unreadable signal expiry does not count as expired, exactly as before. |
| `PROFESSOR_SESSION_KEY` | `auth/professor.ts` | The `localStorage` key, also the `StorageEvent.key` other tabs receive. |

### Using them

A read-only professor screen:

```tsx
const { requireSession, handleUnauthorized } = useProfessorSession();
const load = useCallback(async (): Promise<RequestResult<Summary>> => {
  const session = requireSession();
  return session ? api.getSummary(session.accessToken, lectureId) : SKIP_REQUEST;
}, [lectureId, requireSession]);
const { data, loading, error, reload } = useApiResource(load, { handleError: handleUnauthorized });
```

A screen that shows protected data and changes it must also bind every `await` to the account.
`features/brief/brief-screen.tsx` is the reference: `useRequestLifecycle` for `read` and `mutation`
slots, `useProtectedProfessorSession` with a `clearProtectedState` reset, `acquire()` / `begin()` /
`isCurrent()` around reads, `current()` before and `isCurrent()` after a mutation, and
`isUncertainOutcome` to re-read server state instead of replaying a mutation.

## Where each screen stands

| Screen | Uses |
| --- | --- |
| BriefNext, Autonomy | `useRequestLifecycle`, `useProtectedProfessorSession`, `useOnlineStatus`, `isUncertainOutcome` |
| Course memory | `useRequestLifecycle`, `useProfessorSession`, `useOnlineStatus`, `isUnauthorized` |
| Professor home | `useProfessorSession` |
| Professor live | `useProfessorSession` for the mount read, 401 and local expiry; the realtime client is untouched |
| Lecture summary, presentation | `useProfessorSession` and `useApiResource` |
| Privacy, status | `useApiResource` (status polls every 15 s through `reload`) |
| GapCards | `useOnlineStatus`, `hasValidReplayAccess` |
| Replay | `useOnlineStatus`, `hasValidReplayAccess`, `isUncertainOutcome` |
| Join, Handoff | `useOnlineStatus`, `isBrowserOnline` |
| Student lecture | `isSignalTokenExpired` |

### Deliberately left local

- **Course memory leaves to `/professor`** when a response arrives under a different account, while
  BriefNext and Autonomy reload under the new one. That is a product decision with its own tests, so
  it stays in the screen, together with its `storage` listener.
- **GapCards and Replay** keep their own mounted / `AbortController` bookkeeping. It is interleaved
  with the IndexedDB history-revision protocol and uses the mounted flag without a request, so moving
  it would need a wider `useRequestLifecycle` API and touch the most delicate local-first code. This
  is a candidate for a follow-up, not part of this change.
- **Handoff** keeps its per-attempt controller and `hashchange` listener inside one effect.
- **Login** keeps its own `getProfessorSession()` check; a 401 there means wrong credentials, not an
  expired session.
- **`lib/ws/client.ts`** keeps its own `online` / `offline` listeners; it is a class, not a screen.
- **`errorKey` functions** stay per screen: the codes and messages differ.
- Replay treats **401 or 403** as "access expired"; that differs from the professor 401 on purpose.

## What changed in behaviour

Screens, API calls, messages and dictionary keys are unchanged, except for these differences:

1. **Presentation, on a 401, now also clears the stored professor session**, like every other
   professor screen. It used to redirect to `/login` only, which left a rejected token in storage.
   `presentation-screen.test.tsx` asserts the new behaviour.
2. **Summary and presentation show the loading state when `lectureId` changes** while mounted. They
   used to keep the previous lecture's data on screen, with no loading state, until the new one arrived.
3. **Status ignores a poll result that a newer poll superseded.** Overlapping polls used to be applied
   in arrival order.

## How it was verified

The order mattered: tests first, then the migration.

1. Characterization tests were written for the screens that had none (summary, presentation, privacy,
   status, professor home, join, professor live) and run **against the unchanged code**.
2. The hooks were written with their own unit tests, including React StrictMode cases.
3. Each screen was migrated and its existing suite was run without edits (BriefNext 41 tests, Autonomy
   32, course memory 16, GapCards 19, Replay 16, Handoff 9). The only edited test is the presentation
   401 case, for difference 1.
4. All feature tests were run with `reactStrictMode: true` on the code before and after the
   refactoring. The same 29 tests fail in both runs (they count `fetch` calls, which StrictMode
   doubles), so the refactoring changed no StrictMode behaviour.
5. The production build was served and **all 18 page routes** were rendered in headless Chromium with
   the API mocked at the network layer, together with real offline / online transitions on seven
   screens, a 401 on six professor screens and the cross-tab account switch and sign-out on BriefNext.
   Exact results are in [BUILD_LOG.md](../BUILD_LOG.md).

## The "13 screens" count

The roadmap speaks of 13 screens. That was the route count of the first release. The production build
now emits 18 page routes: `/`, `/login`, `/professor`, `/join/[code]`, `/s/[lectureId]`,
`/replay/[lectureId]`, `/materials`, `/materials/[lectureId]`, `/p/[lectureId]`,
`/p/[lectureId]/present`, `/summary/[lectureId]`, `/brief/[lectureId]`, `/cohort/[courseId]`,
`/settings/autonomy/[lectureId]`, `/handoff`, `/privacy`, `/status` and `/offline`. All 18 were checked.

## Size

Production code in `features/` lost 438 lines and gained 171; the shared code in `lib/` gained 330.
Overall that is about 58 lines more, not fewer. The gain is that each rule now exists once, is tested in
isolation, and the screens that carried the most risk are 60 lines shorter (BriefNext 448 to 389
lines, Autonomy 284 to 227).
