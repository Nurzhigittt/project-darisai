import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AllCardsScreen } from "@/features/gapcards/all-cards-screen";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import * as storage from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/components/ui/toast";
import { json, stubFetch } from "@/test/api-mocks";

const label = (key: string) => dictionaries.en[key] ?? key;

async function seedLecture(id: string, title: string, front: string, replayOpen = true) {
  await storage.saveSession({
    lectureId: id, joinCode: "ABC123", signalToken: "test-only", replayToken: "test-only",
    lecture: { id, title, language: "en", status: "ended", course_title: "Physics" },
    wsUrl: "ws://localhost/ws", joinedAt: new Date().toISOString(), signalTokenExpiresAt: new Date().toISOString(),
    replayTokenExpiresAt: new Date(Date.now() + (replayOpen ? 3600_000 : -3600_000)).toISOString(), nextSeq: 1, cooldownUntil: 0,
  });
  await storage.saveStoredGapCards(id, [{ id: `${id}:card`, lectureId: id, front, quote: `Quote for ${title}`, offsetMs: 30_000, createdAt: new Date().toISOString(), conceptTitle: title }]);
}

const view = () => render(<I18nProvider><ThemeProvider><ToastProvider><AllCardsScreen /></ToastProvider></ThemeProvider></I18nProvider>);

beforeEach(async () => {
  localStorage.clear(); localStorage.setItem("daris.locale", "en");
  await storage.resetLocalDbForTests();
  await new Promise<void>((resolve) => { const request = indexedDB.deleteDatabase("daris-local-v1"); request.onsuccess = () => resolve(); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AllCardsScreen", () => {
  it("drops the cards of a lecture the lecturer deleted", async () => {
    await seedLecture("lecture-a", "Mechanics", "What is net force?");
    await seedLecture("lecture-b", "Statistics", "Is correlation causation?");
    stubFetch((url) => json({ available: !url.pathname.includes("lecture-a") }));
    view();
    expect(await screen.findByText("“Mechanics” was deleted by the lecturer and removed from this device.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Open card: What is net force?" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Open card: Is correlation causation?" })).toBeInTheDocument();
  });

  it("lists cards from every lecture with a lecture filter", async () => {
    await seedLecture("lecture-a", "Mechanics", "What is net force?");
    await seedLecture("lecture-b", "Statistics", "Is correlation causation?", false);
    view();
    expect(await screen.findByRole("heading", { level: 1, name: label("gapcards.allTitle") })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Open card: What is net force?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open card: Is correlation causation?" })).toBeInTheDocument();
    const lecture = screen.getByRole("combobox", { name: label("gapcards.filter.lecture") });
    expect(within(lecture).getAllByRole("option").map((option) => option.textContent)).toEqual(
      expect.arrayContaining([label("gapcards.filter.allLectures"), "Mechanics", "Statistics"]),
    );
    fireEvent.change(lecture, { target: { value: "lecture-b" } });
    expect(screen.queryAllByText("What is net force?")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: label("study.cards.flip") }));
    // That lecture's review has closed: no jump into it.
    expect(screen.queryByRole("link", { name: label("study.cards.openMoment") })).not.toBeInTheDocument();
  });

  it("refuses a rating for a lecture removed meanwhile and reloads", async () => {
    await seedLecture("lecture-a", "Mechanics", "What is net force?");
    await seedLecture("lecture-b", "Statistics", "Is correlation causation?");
    view();
    fireEvent.click(await screen.findByRole("button", { name: "Open card: What is net force?" }));
    await storage.forgetLecture("lecture-a");
    fireEvent.click(screen.getByRole("button", { name: /^I know it, / }));
    expect(await screen.findByText(label("gapcards.historyChanged"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryAllByText("What is net force?")).toHaveLength(0));
    expect(screen.getByRole("button", { name: "Open card: Is correlation causation?" })).toBeInTheDocument();
    expect(await storage.listStoredGapCards("lecture-a")).toEqual([]);
  });

  it("saves I know it on this device and counts it", async () => {
    await seedLecture("lecture-a", "Mechanics", "What is net force?");
    view();
    fireEvent.click(await screen.findByRole("button", { name: /^I know it, / }));
    expect(await screen.findByText(label("gapcards.reviewSaved"))).toBeInTheDocument();
    expect((await storage.listStoredGapCards("lecture-a"))[0]?.review?.lastRating).toBe("good");
  });

  it("shows the empty state with a way to My materials", async () => {
    view();
    expect(await screen.findByText(label("gapcards.emptyTitle"))).toBeInTheDocument();
    expect(screen.getByText(label("gapcards.allEmptyBody"))).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: new RegExp(label("materials.back")) })[0]).toHaveAttribute("href", "/materials");
  });
});
