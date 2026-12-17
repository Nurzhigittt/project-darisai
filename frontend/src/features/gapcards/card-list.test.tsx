import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GapCardList, type CardLecture } from "@/features/gapcards/card-list";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { nextGapCardReview, type GapCardRating, type StoredGapCard } from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";

const label = (key: string) => dictionaries.en[key] ?? key;
const now = Date.parse("2026-12-18T12:00:00Z");

const lectures: CardLecture[] = [
  { id: "mech", title: "Mechanics", reviewOpen: true },
  { id: "stat", title: "Statistics", reviewOpen: false },
];

function card(id: string, over: Partial<StoredGapCard> = {}): StoredGapCard {
  return {
    id, lectureId: "mech", front: `Question ${id}`, quote: `Quote ${id}`, offsetMs: 65_000,
    createdAt: "2026-12-17T10:00:00Z", conceptTitle: "Net force", ...over,
  };
}

const cards: StoredGapCard[] = [
  card("a"),
  card("b", { conceptTitle: "Friction" }),
  card("c", { lectureId: "stat", conceptTitle: "Correlation", offsetMs: 125_000 }),
  card("d", { review: { box: 1, reviewCount: 1, lastRating: "good", reviewedAt: "2026-12-18T10:00:00Z", dueAt: "2026-12-19T10:00:00Z" } }),
  card("e", { conceptTitle: undefined }),
];

/** The list with a parent that stores what onRate returns, like the screens do. */
function Harness({ lectureId, onRate }: { lectureId?: string; onRate?: (card: StoredGapCard, rating: GapCardRating) => void }) {
  const [items, setItems] = useState(cards);
  return (
    <GapCardList
      cards={items}
      lectures={lectures}
      lectureId={lectureId}
      onRate={async (target, rating) => {
        onRate?.(target, rating);
        const updated = { ...target, review: nextGapCardReview(target.review, rating, Date.now()) };
        setItems((current) => current.map((item) => item.id === updated.id ? updated : item));
        return updated;
      }}
    />
  );
}

const view = (node: React.ReactNode) => render(<I18nProvider><ThemeProvider>{node}</ThemeProvider></I18nProvider>);
const questions = () => screen.queryAllByRole("button", { expanded: false }).concat(screen.queryAllByRole("button", { expanded: true }))
  .map((button) => button.querySelector("[data-card-question]")?.textContent).filter(Boolean);

beforeEach(() => {
  localStorage.setItem("daris.locale", "en");
  vi.spyOn(Date, "now").mockReturnValue(now);
});
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("GapCardList", () => {
  it("shows only cards to review by default and counts them", () => {
    view(<Harness />);
    expect(screen.getByRole("button", { name: label("gapcards.status.review") })).toHaveAttribute("aria-pressed", "true");
    expect(questions()).toEqual(["Question a", "Question b", "Question c", "Question e"]);
    expect(screen.getByText("4 of 5 to review")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("gapcards.status.done") }));
    expect(questions()).toEqual(["Question d"]);
    expect(screen.getByText("Back on 19 Dec")).toBeInTheDocument();
  });

  it("filters by topic and by lecture; hides the lecture filter when fixed", () => {
    const { unmount } = view(<Harness />);
    fireEvent.change(screen.getByRole("combobox", { name: label("gapcards.filter.topic") }), { target: { value: "Friction" } });
    expect(questions()).toEqual(["Question b"]);
    fireEvent.change(screen.getByRole("combobox", { name: label("gapcards.filter.topic") }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: label("gapcards.filter.lecture") }), { target: { value: "stat" } });
    expect(questions()).toEqual(["Question c"]);
    unmount();
    view(<Harness lectureId="mech" />);
    expect(screen.queryByRole("combobox", { name: label("gapcards.filter.lecture") })).not.toBeInTheDocument();
    expect(questions()).toEqual(["Question a", "Question b", "Question e"]);
  });

  it("cards without a topic add no empty topic option", () => {
    view(<Harness />);
    const topics = within(screen.getByRole("combobox", { name: label("gapcards.filter.topic") })).getAllByRole("option").map((option) => option.textContent);
    expect(topics).toEqual([label("gapcards.filter.allTopics"), "Correlation", "Friction", "Net force"]);
  });

  it("expands a card to its quote and offers the jump only while the review is open", () => {
    view(<Harness />);
    const open = screen.getByRole("button", { name: /Question a/ });
    expect(screen.queryByText("Quote a")).not.toBeInTheDocument();
    fireEvent.click(open);
    expect(open).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Quote a")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open 01:05 in the review" })).toHaveAttribute("href", "/replay/mech#offset-65000");
    fireEvent.click(screen.getByRole("button", { name: /Question c/ }));
    expect(screen.getByText("Quote c")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /02:05/ })).not.toBeInTheDocument();
  });

  it("Got it rates good and keeps the card in view with its return date until a filter changes", async () => {
    const rated = vi.fn();
    view(<Harness onRate={rated} />);
    fireEvent.click(screen.getByRole("button", { name: /Question a/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Got it, / }));
    await waitFor(() => expect(rated).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), "good"));
    expect(questions()).toContain("Question a");
    expect(screen.getByRole("button", { name: /Question a/ })).toHaveTextContent("Back on 19 Dec");
    // One rating per card per view: a second press would push it two boxes up the schedule.
    expect(screen.getByRole("button", { name: /^Got it, / })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Review again, / })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: label("gapcards.status.all") }));
    fireEvent.click(screen.getByRole("button", { name: label("gapcards.status.review") }));
    expect(questions()).not.toContain("Question a");
  });

  it("Review again rates again and the card stays To review", async () => {
    const rated = vi.fn();
    view(<Harness onRate={rated} />);
    fireEvent.click(screen.getByRole("button", { name: /Question b/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Review again, / }));
    await waitFor(() => expect(rated).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }), "again"));
    fireEvent.click(screen.getByRole("button", { name: label("gapcards.status.all") }));
    fireEvent.click(screen.getByRole("button", { name: label("gapcards.status.review") }));
    expect(questions()).toContain("Question b");
  });

  it("names the return interval in Kazakh, where the browser has no unit data", () => {
    localStorage.setItem("daris.locale", "kk");
    // Chromium has no Kazakh unit data and answers in English; Node's full ICU would hide that.
    const Real = Intl.NumberFormat;
    vi.spyOn(Intl, "NumberFormat").mockImplementation(((_locale: string, options?: Intl.NumberFormatOptions) => new Real("en", options)) as unknown as typeof Intl.NumberFormat);
    view(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Question a/ }));
    expect(screen.getByRole("button", { name: `${dictionaries.kk["gapcards.gotIt"]}, 1 күн` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `${dictionaries.kk["gapcards.again"]}, 10 мин` })).toBeInTheDocument();
  });

  it("says so when the filters leave nothing", () => {
    view(<Harness lectureId="stat" />);
    fireEvent.click(screen.getByRole("button", { name: label("gapcards.status.done") }));
    expect(screen.getByText(label("gapcards.noMatch"))).toBeInTheDocument();
  });
});
