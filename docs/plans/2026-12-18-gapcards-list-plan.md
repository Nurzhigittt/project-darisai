# GapCards as a working list: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Replace the one-card flashcard flipper with a filterable list of cards. The list is shared by a new All cards page and the lecture's Cards tab.

**Architecture:**
- A pure status helper decides "to review" or "got it" from the stored Leitner review.
- One presentational `GapCardList` takes the cards, the lectures, the filters and an `onRate` callback.
- Two screens own the data and the write guards: `GapCardsScreen` (one lecture, creates cards) and `AllCardsScreen` (every lecture).

**Tech stack:** Next.js App Router, React, Tailwind, IndexedDB via `idb`, vitest with jsdom and fake-indexeddb, Playwright with axe.

**Spec:** `docs/plans/2026-12-18-gapcards-list-design.md`

## Global constraints

- Frontend only. Cards stay in IndexedDB `daris-local-v1`. No schema or version change.
- **Got it** rates `good`; **Review again** rates `again`. Both go through `reviewStoredGapCard(id, rating, now, expectedRevision)`.
- EN, RU and KK copy for every new string. Each language name is written in itself. No AI attribution anywhere.
- Brand palette and Geologica headings. Light and dark themes. prefers-reduced-motion is respected.
- One commit for the whole item (the user's rule: one commit per group).

## Review focus

1. A card from a lecture that was removed in another tab, rated on All cards. Expected: no write, the "history changed" message, and the list reloads. (Task 4 test.)
2. A legacy card rated `hard` or `easy` with a future due date. Expected: Got it. (Task 1 test.)
3. A card without `conceptTitle`. Expected: no blank topic option; it shows under "All topics" only. (Task 2 test.)
4. Rating while offline. Expected: rating still works, because it is local. (Covered by the existing offline test, updated in Task 3.)
5. Pressing Got it while the filter is "To review". Expected: the card stays in view with its new date until a filter changes. (Task 2 test.)

---

### Task 1: Card status

**Files:**
- Create: `frontend/src/features/gapcards/card-status.ts`
- Test: `frontend/src/features/gapcards/card-status.test.ts`

**Produces:**
- `export type CardStatus = "review" | "done";`
- `export function cardStatus(card: Pick<StoredGapCard, "review">, now: number): CardStatus`

- [ ] **Write the failing tests.** Each case and its expected status:

  | Case | Expected |
  |---|---|
  | no review | `"review"` |
  | `lastRating: "again"`, due in 10 min | `"review"` |
  | `good`, due tomorrow | `"done"` |
  | `good`, due yesterday | `"review"` |
  | `hard` or `easy`, due in the future | `"done"` |
  | an unparseable `dueAt` | `"review"` |

- [ ] **Run** `pnpm exec vitest run src/features/gapcards/card-status.test.ts`. Expected: it fails because the module does not exist.
- [ ] **Implement** to the rule in the spec.
- [ ] **Run again.** Expected: pass.

### Task 2: GapCardList

**Files:**
- Create: `frontend/src/features/gapcards/card-list.tsx`
- Test: `frontend/src/features/gapcards/card-list.test.tsx`
- Modify: `frontend/src/lib/i18n/gapcards.ts` (new keys in en, ru and kk)

**Consumes:** `cardStatus` from Task 1.

**Produces:**
```ts
export type CardLecture = { id: string; title: string; reviewOpen: boolean };
export function GapCardList(props: {
  cards: StoredGapCard[];
  lectures: CardLecture[];
  /** Fixes the lecture and hides its filter (the lecture's Cards tab). */
  lectureId?: string;
  disabled?: boolean;
  onRate: (card: StoredGapCard, rating: "good" | "again") => Promise<StoredGapCard | null>;
}): JSX.Element;
```

**Behaviour:**
- Filters:
  - a Select for lecture (hidden when `lectureId` is set);
  - a Select for topic, built from the distinct `conceptTitle` values;
  - a three-button status group (`aria-pressed`): To review (the default), Got it, All.
- A summary line: "{n} to review · {m} cards".
- Each row is a `<li>` with a disclosure `button` (`aria-expanded`, `aria-controls`). The button shows the question, the topic, the lecture (only without `lectureId`), the status (or "Back on {date}") and the timestamp.
- An expanded row shows:
  - the quote;
  - the citation: a PDF page or a time range;
  - the jump link `/replay/{lectureId}#offset-{offsetMs}`, only when `reviewOpen`;
  - the Got it and Review again buttons, each with its interval from `nextGapCardReview`.
- Ids rated in this view stay visible until any filter changes.
- When nothing matches: the `gapcards.noMatch` text.

**New keys:**
- `gapcards.filter.lecture`, `gapcards.filter.topic`, `gapcards.filter.status`
- `gapcards.filter.allLectures`, `gapcards.filter.allTopics`
- `gapcards.status.review`, `gapcards.status.done`, `gapcards.status.all`
- `gapcards.backOn`, `gapcards.gotIt`, `gapcards.again`, `gapcards.jump`
- `gapcards.summary`, `gapcards.noMatch`

- [ ] **Write the failing tests:**
  - `shows only cards to review by default and counts them`
  - `filters by topic and by lecture; hides the lecture filter when fixed`
  - `expands a card to its quote and offers the jump only while the review is open`
  - `Got it rates good and keeps the card in view with its return date until a filter changes`
  - `Review again rates again and the card stays To review`
  - `cards without a topic add no empty topic option`
- [ ] **Run.** Expected: fail.
- [ ] **Implement.** Use the shared `Select` from `components/ui/select.tsx`.
- [ ] **Run.** Expected: pass.

### Task 3: The lecture's Cards tab

**Files:**
- Modify: `frontend/src/features/gapcards/gapcards-screen.tsx`, `frontend/src/features/gapcards/gapcards-screen.test.tsx`

**Consumes:** `GapCardList` and `CardLecture` from Task 2.

- [ ] **Update the existing tests.** Change those that flip or rate one card so they open the row and press Got it or Review again. Keep every generation, abort, revision, offline and validation test as it is.
- [ ] **Change the screen:**
  - Remove `index`, `flipped` and `rated`, and the article and nav markup.
  - `rate(card, rating)` keeps the `historyUnchanged` guard and returns the updated card or `null`.
  - The compact heading matches My materials: back link, a lecture-title h1 at `text-2xl`, the tabs.
  - The create and refresh button and the hints stay above the list.
- [ ] **Run** `pnpm exec vitest run src/features/gapcards`. Expected: pass.

### Task 4: All cards page

**Files:**
- Create: `frontend/src/features/gapcards/all-cards-screen.tsx`, `frontend/src/features/gapcards/all-cards-screen.test.tsx`, `frontend/src/app/(post)/materials/cards/page.tsx`
- Modify:
  - `frontend/src/features/library/learning-library.tsx`: add an "All cards" link in the heading;
  - its test;
  - `frontend/e2e/accessibility.spec.ts`: axe on `/materials/cards` with seeded cards, light 1280 and dark 390.

**Consumes:** `GapCardList` from Task 2, and `listSessions`, `listStoredGapCards`, `getHistoryRevision` and `reviewStoredGapCard` from `lib/storage/db.ts`.

**Behaviour:**
- Load the sessions, then each lecture's cards and revision.
- `reviewOpen = hasValidReplayAccess(session, now)`.
- `onRate` passes that lecture's revision. On `null`, show `gapcards.historyChanged` and reload.
- With no cards: an EmptyState with `gapcards.allEmptyBody` and a link to My materials.

- [ ] **Write the failing tests:**
  - `lists cards from every lecture with a lecture filter`
  - `refuses a rating for a lecture removed meanwhile and reloads`
  - `shows the empty state with a way to My materials`
- [ ] **Implement** the screen, the route and the link.
- [ ] **Run** the vitest suites. Expected: pass.

### Task 5: Clean up and verify

- [ ] Remove the i18n keys that no code uses any more: `flip`, `hide`, `position`, `cardNavigation`, `previous`, `next`, `ratingPrompt`, `rating.*`, `reviewProgress`, `subtitle`. First grep `src` and `e2e` for each one.
- [ ] Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and the full Playwright suite. Expected: everything passes.
- [ ] Take screenshots in EN light at 1280, RU dark at 1280 and KK at 390.
- [ ] Commit item 18 as one commit, staging explicit paths.
