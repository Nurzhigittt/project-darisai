import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CardDeck, type CardLecture } from "@/features/gapcards/card-deck";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { nextGapCardReview, type StoredGapCard } from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";

const label = (key: string) => dictionaries.en[key] ?? key;
const now = Date.parse("2026-12-18T12:00:00Z");
const lectures: CardLecture[] = [{ id: "mech", title: "Mechanics", reviewOpen: true }, { id: "stat", title: "Statistics", reviewOpen: false }];

function card(id: string, over: Partial<StoredGapCard> = {}): StoredGapCard {
  return { id, lectureId: "mech", front: `Question ${id}`, quote: `Quote ${id}`, offsetMs: 65_000, createdAt: "2026-12-17T10:00:00Z", conceptTitle: "Net force", ...over };
}

function Harness({ initial, lectureId, onRate }: { initial: StoredGapCard[]; lectureId?: string; onRate?: (id: string, rating: string) => void }) {
  const [items, setItems] = useState(initial);
  return <CardDeck
    cards={items}
    lectures={lectures}
    lectureId={lectureId}
    onRate={async (target, rating) => {
      onRate?.(target.id, rating);
      const updated = { ...target, review: nextGapCardReview(target.review, rating, Date.now()) };
      setItems((current) => current.map((item) => item.id === updated.id ? updated : item));
      return updated;
    }}
  />;
}

const view = (node: React.ReactNode) => render(<I18nProvider><ThemeProvider>{node}</ThemeProvider></I18nProvider>);
const position = () => screen.getByText(/^Card \d+ of \d+$/).textContent;

beforeEach(() => { localStorage.setItem("daris.locale", "en"); vi.spyOn(Date, "now").mockReturnValue(now); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("CardDeck", () => {
  it("turns the card with Space and pages with the arrow keys", () => {
    view(<Harness initial={[card("a"), card("b"), card("c")]} lectureId="mech" />);
    expect(position()).toBe("Card 1 of 3");
    const flipper = screen.getByTestId("card-flipper");
    fireEvent.keyDown(document.body, { key: " " });
    expect(flipper).toHaveAttribute("data-flipped", "true");
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(position()).toBe("Card 2 of 3");
    // The next card arrives face up: the answer of the new card is never shown in passing.
    expect(screen.getByTestId("card-flipper")).toHaveAttribute("data-flipped", "false");
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(position()).toBe("Card 3 of 3");
  });

  it("ignores the keys while the student types in a field", () => {
    view(<><input aria-label="note" /><Harness initial={[card("a"), card("b")]} lectureId="mech" /></>);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "note" }), { key: "ArrowRight" });
    expect(position()).toBe("Card 1 of 2");
  });

  it("counts the marks of this round and moves to the next card", async () => {
    const rated = vi.fn();
    view(<Harness initial={[card("a"), card("b")]} lectureId="mech" onRate={rated} />);
    fireEvent.click(screen.getByRole("button", { name: /^I know it, / }));
    await waitFor(() => expect(position()).toBe("Card 2 of 2"));
    fireEvent.click(screen.getByRole("button", { name: /^Review again, / }));
    await waitFor(() => expect(rated).toHaveBeenCalledTimes(2));
    expect(rated.mock.calls).toEqual([["a", "good"], ["b", "again"]]);
    const set = within(screen.getByRole("region", { name: /^All cards in the set/ }));
    expect(set.getByRole("button", { name: "Open card: Question a" })).toHaveTextContent(label("study.cards.status.know"));
    expect(set.getByRole("button", { name: "Open card: Question b" })).toHaveTextContent(label("study.cards.status.again"));
  });

  it("keeps a marked card in the round until a filter changes", async () => {
    view(<Harness initial={[card("a"), card("b")]} lectureId="mech" />);
    fireEvent.click(screen.getByRole("button", { name: label("study.cards.filter.review") }));
    fireEvent.click(screen.getByRole("button", { name: /^I know it, / }));
    await waitFor(() => expect(position()).toBe("Card 2 of 2"));
    fireEvent.click(screen.getByRole("button", { name: label("study.cards.filter.review") }));
    expect(position()).toBe("Card 1 of 1");
  });

  it("opens a card from the set and shuffles without losing any", () => {
    view(<Harness initial={[card("a"), card("b"), card("c")]} lectureId="mech" />);
    fireEvent.click(screen.getByRole("button", { name: "Open card: Question c" }));
    expect(position()).toBe("Card 3 of 3");
    fireEvent.click(screen.getByRole("button", { name: label("study.cards.shuffle") }));
    expect(position()).toBe("Card 1 of 3");
    const set = within(screen.getByRole("region", { name: /^All cards in the set/ }));
    expect(set.getAllByRole("button").map((button) => button.getAttribute("aria-label")).sort()).toEqual(["Open card: Question a", "Open card: Question b", "Open card: Question c"]);
  });

  it("filters by lecture in All cards and links to the moment only while that review is open", () => {
    view(<Harness initial={[card("a"), card("s", { lectureId: "stat" })]} />);
    fireEvent.click(screen.getByRole("button", { name: label("study.cards.flip") }));
    expect(screen.getByRole("link", { name: label("study.cards.openMoment") })).toHaveAttribute("href", "/materials/mech/review#offset-65000");
    fireEvent.change(screen.getByRole("combobox", { name: label("gapcards.filter.lecture") }), { target: { value: "stat" } });
    expect(position()).toBe("Card 1 of 1");
    fireEvent.click(screen.getByRole("button", { name: label("study.cards.flip") }));
    expect(screen.queryByRole("link", { name: label("study.cards.openMoment") })).not.toBeInTheDocument();
  });
});
