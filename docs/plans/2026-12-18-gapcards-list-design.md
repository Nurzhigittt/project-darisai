# GapCards as a working list: design

Short design, agreed in conversation on 2026-12-18.

## Intent

After a lecture a student works through their gaps across all lectures. Instead of one deck flipped card by card, they need a list to filter, open, mark and return to.

## Goals

- A list of cards with filters: lecture, topic (`conceptTitle`), status.
- A card opens in place: lecture quote, citation, a jump to the lecture moment.
- Two marks: **Got it** and **Review again**.
- The local Leitner schedule from the roadmap stays.

## Non-goals

- No server changes, no accounts, no syncing. Cards stay in IndexedDB.
- No change to how cards are created.

## Anti-goals

- A "Got it" card that never comes back. The schedule must still bring it back.
- A jump link that leads to a closed review.

## Approaches

1. **One shared list on two pages (chosen).** A new page "All cards" (`/materials/cards`) has the lecture filter. The lecture's Cards tab shows the same list with its lecture fixed. Creating cards stays on the tab, because it needs that lecture's review pass.
2. Only the lecture tab, with the lecture filter switching pages. Rejected: no overview, and the filter becomes navigation.
3. Replace the tab with the shared page. Rejected: creating cards moves away from its lecture.

## Decisions

- **Got it** is the `good` rating: the card comes back after 1, 2, 4, 8, then 16 days.
- **Review again** is the `again` rating: the card comes back in 10 minutes.
- `hard` and `easy` leave the interface. Stored reviews made with them still read correctly.
- Status:
  - **To review**: no review, last rating `again`, or the due date has passed.
  - **Got it**: otherwise. The row shows the date the card comes back.
- The status filter offers To review / Got it / All, and defaults to To review.
- A card rated during the current view stays visible, showing its new status, until the filters change. This way it doesn't vanish under the pointer.
- The jump link shows only while that lecture's review is open. When the review is closed, only the timestamp is shown.
- Writes keep the per-lecture `historyRevision` guard. A rejected write reports the existing "history changed" message.
- My materials links to All cards from its heading.
- The lecture Cards tab gets the compact heading used by My materials, in place of the large hero.

## Left to the builder

- Component boundaries, i18n wording in EN/RU/KK, and tests (unit and axe e2e).
