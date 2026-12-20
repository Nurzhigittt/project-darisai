import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LearningLibrary } from "@/features/library/learning-library";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import * as storage from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/components/ui/toast";
import { json, stubFetch } from "@/test/api-mocks";

const lectureId = "local-library-test-lecture";
const label = (key: string) => dictionaries.en[key] ?? key;

beforeEach(async () => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); },
  });
  localStorage.clear(); localStorage.setItem("daris.locale", "en");
  await storage.resetLocalDbForTests();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("daris-local-v1");
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
  });
  await storage.saveSession({
    lectureId, joinCode: "TEST01", signalToken: "test-signal-pass", replayToken: "test-replay-pass",
    lecture: { id: lectureId, title: "Local mechanics lecture", course_title: "Physics", status: "ended", language: "en" },
    wsUrl: "ws://localhost/ws", joinedAt: "2026-11-26T10:00:00Z", signalTokenExpiresAt: "2026-11-26T11:00:00Z", replayTokenExpiresAt: "2026-11-27T10:00:00Z", nextSeq: 1, cooldownUntil: 0,
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function view() { return <I18nProvider><ThemeProvider><ToastProvider><LearningLibrary /></ToastProvider></ThemeProvider></I18nProvider>; }

/** Opens the row's ⋯ menu and chooses Remove from this device. */
async function askToRemove() {
  fireEvent.click(await screen.findByRole("button", { name: "More actions for “Local mechanics lecture”" }));
  fireEvent.click(screen.getByRole("menuitem", { name: label("study.lib.remove") }));
  return screen.getByRole("dialog", { name: label("study.del.title") });
}

describe("local learning history removal", () => {
  it("requires confirmation and preserves local history when cancelled", async () => {
    await storage.saveStoredGapCards(lectureId, [{ id: "saved-card", lectureId, front: "Recall force", quote: "Force changes acceleration", offsetMs: 12000, createdAt: "2026-11-26T10:00:00Z" }]);
    const clear = vi.spyOn(storage, "forgetLecture");
    render(view());
    const dialog = await askToRemove();
    expect(within(dialog).getByText(label("study.del.body"))).toBeInTheDocument();
    expect(within(dialog).getByText("Local mechanics lecture")).toBeInTheDocument();
    expect(within(dialog).getByText(label("study.del.cards"))).toBeInTheDocument();
    expect(clear).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: label("study.del.keep") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(clear).not.toHaveBeenCalled();
    expect(await storage.listStoredGapCards(lectureId)).toHaveLength(1);
    expect(screen.queryByText(label("library.cleared"))).not.toBeInTheDocument();
  });

  it("removes the lecture, its signals and its cards from this device after confirmation", async () => {
    await storage.recordConfirmedSignal({ id: "sig-1", lectureId, clientSeq: 1, offsetMs: 5000, acceptedAt: "2026-11-26T10:00:05Z" });
    await storage.saveStoredGapCards(lectureId, [{ id: "saved-card", lectureId, front: "Recall force", quote: "Force changes acceleration", offsetMs: 12000, createdAt: "2026-11-26T10:00:00Z" }]);
    render(view());
    await screen.findByRole("rowheader", { name: /Local mechanics lecture/ });
    fireEvent.click(within(await askToRemove()).getByRole("button", { name: label("study.del.confirm") }));
    expect(await screen.findByText(label("library.cleared"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("rowheader", { name: /Local mechanics lecture/ })).not.toBeInTheDocument();
    expect(screen.getByText(label("library.empty"))).toBeInTheDocument();
    expect(await storage.getSession(lectureId)).toBeNull();
    expect(await storage.listConfirmedSignals(lectureId)).toHaveLength(0);
    expect(await storage.listStoredGapCards(lectureId)).toHaveLength(0);
  });

  it("removes a lecture that has nothing saved yet, so the button always does something", async () => {
    render(view());
    await screen.findByRole("rowheader", { name: /Local mechanics lecture/ });
    fireEvent.click(within(await askToRemove()).getByRole("button", { name: label("study.del.confirm") }));
    await waitFor(() => expect(screen.queryByRole("rowheader", { name: /Local mechanics lecture/ })).not.toBeInTheDocument());
    expect(await storage.listSessions()).toHaveLength(0);
  });

  it("reports a failed removal and keeps the lecture listed", async () => {
    // The failure could be in another history store; empty displayed counts are
    // insufficient proof that the database transaction committed.
    const clear = vi.spyOn(storage, "forgetLecture").mockResolvedValue(false);
    render(view());
    fireEvent.click(within(await askToRemove()).getByRole("button", { name: label("study.del.confirm") }));
    expect(await screen.findByText(label("library.clearFailed"))).toBeInTheDocument();
    expect(clear).toHaveBeenCalledExactlyOnceWith(lectureId);
    expect(screen.queryByText(label("library.cleared"))).not.toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: /Local mechanics lecture/ })).toBeInTheDocument();
  });

  it("lists each lecture with its date and time, moments reviewed, cards and review deadline", async () => {
    await storage.recordConfirmedSignal({ id: "sig-1", lectureId, clientSeq: 1, offsetMs: 5000, acceptedAt: "2026-11-26T10:00:05Z" });
    await storage.recordConfirmedSignal({ id: "sig-2", lectureId, clientSeq: 2, offsetMs: 9000, acceptedAt: "2026-11-26T10:00:09Z" });
    await storage.saveReplayProgress({
      id: `${lectureId}:5000`, lectureId, offsetMs: 5000, conceptTitle: "Force", recap: "Recap", recapCitations: [], source: "template",
      messages: [], completed: true, outcome: "clear", updatedAt: "2026-11-26T11:00:00Z",
    });
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-26T12:00:00Z"));
    render(view());
    const title = await screen.findByRole("rowheader", { name: /Local mechanics lecture/ });
    expect(title).toHaveTextContent("Physics");
    expect(screen.getByRole("heading", { level: 1, name: label("materials.title") })).toBeInTheDocument();
    expect(screen.getByText(/1 lecture · stored only on this device/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /All cards/ })).toHaveAttribute("href", "/materials/cards");
    const row = title.closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]!.querySelector("time")).toHaveAttribute("dateTime", "2026-11-26T10:00:00Z");
    expect(cells[1]).toHaveTextContent("2 moments");
    expect(cells[1]).toHaveTextContent("1 of 2 reviewed");
    expect(cells[2]).toHaveTextContent("0");
    expect(cells[3]).toHaveTextContent("Open");
    expect(cells[3]).toHaveTextContent("until 27 Nov");
    expect(within(row).getByRole("link", { name: "Review “Local mechanics lecture”" })).toHaveAttribute("href", `/materials/${lectureId}/review`);
    fireEvent.click(within(row).getByRole("button", { name: "More actions for “Local mechanics lecture”" }));
    expect(within(row).getByRole("menuitem", { name: label("study.lib.lectureCards") })).toHaveAttribute("href", `/materials/${lectureId}/cards`);
  });

  it("marks an expired review as closed and leads to the lecture's cards instead", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-01T00:00:00Z"));
    render(view());
    const row = (await screen.findByRole("rowheader", { name: /Local mechanics lecture/ })).closest("tr")!;
    expect(within(row).getByText(label("study.lib.closed"))).toBeInTheDocument();
    expect(within(row).queryByRole("link", { name: "Review “Local mechanics lecture”" })).not.toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Open “Local mechanics lecture”" })).toHaveAttribute("href", `/materials/${lectureId}/cards`);
  });

  it("filters by review status and searches by title or course", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-01T00:00:00Z"));
    render(view());
    await screen.findByRole("rowheader", { name: /Local mechanics lecture/ });
    fireEvent.click(screen.getByRole("button", { name: "Review open · 0" }));
    expect(screen.queryByRole("rowheader", { name: /Local mechanics lecture/ })).not.toBeInTheDocument();
    expect(screen.getByText(label("study.lib.noMatch"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Closed · 1" }));
    expect(screen.getByRole("rowheader", { name: /Local mechanics lecture/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: label("study.lib.search") }), { target: { value: "physics" } });
    expect(screen.getByRole("rowheader", { name: /Local mechanics lecture/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: label("study.lib.search") }), { target: { value: "chemistry" } });
    expect(screen.queryByRole("rowheader", { name: /Local mechanics lecture/ })).not.toBeInTheDocument();
  });
});

describe("lectures deleted by the lecturer", () => {
  it("removes the row and says why", async () => {
    stubFetch(() => json({ lecture_id: lectureId, available: false }));
    render(view());
    expect(await screen.findByText("“Local mechanics lecture” was deleted by the lecturer and removed from this device.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("link", { name: "Local mechanics lecture" })).not.toBeInTheDocument());
  });

  it("lists local lectures without waiting for the check", async () => {
    stubFetch(() => new Promise<Response>(() => {}));
    render(view());
    expect(await screen.findByRole("link", { name: "Local mechanics lecture" })).toBeInTheDocument();
  });
});
