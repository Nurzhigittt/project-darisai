import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LearningLibrary } from "@/features/library/learning-library";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import * as storage from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/components/ui/toast";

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
afterEach(() => vi.restoreAllMocks());

function view() { return <I18nProvider><ThemeProvider><ToastProvider><LearningLibrary /></ToastProvider></ThemeProvider></I18nProvider>; }

describe("local learning history removal", () => {
  it("requires confirmation and preserves local history when cancelled", async () => {
    await storage.saveStoredGapCards(lectureId, [{ id: "saved-card", lectureId, front: "Recall force", quote: "Force changes acceleration", offsetMs: 12000, createdAt: "2026-11-26T10:00:00Z" }]);
    const clear = vi.spyOn(storage, "forgetLecture");
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "Remove “Local mechanics lecture” from this device" }));
    const dialog = screen.getByRole("dialog", { name: label("library.confirmTitle") });
    expect(within(dialog).getByText(label("library.confirmBody"))).toBeInTheDocument();
    expect(clear).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: label("library.cancel") }));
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
    fireEvent.click(screen.getByRole("button", { name: "Remove “Local mechanics lecture” from this device" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label("library.confirm") }));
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
    fireEvent.click(screen.getByRole("button", { name: "Remove “Local mechanics lecture” from this device" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label("library.confirm") }));
    await waitFor(() => expect(screen.queryByRole("rowheader", { name: /Local mechanics lecture/ })).not.toBeInTheDocument());
    expect(await storage.listSessions()).toHaveLength(0);
  });

  it("reports a failed removal and keeps the lecture listed", async () => {
    // The failure could be in another history store; empty displayed counts are
    // insufficient proof that the database transaction committed.
    const clear = vi.spyOn(storage, "forgetLecture").mockResolvedValue(false);
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "Remove “Local mechanics lecture” from this device" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label("library.confirm") }));
    expect(await screen.findByText(label("library.clearFailed"))).toBeInTheDocument();
    expect(clear).toHaveBeenCalledExactlyOnceWith(lectureId);
    expect(screen.queryByText(label("library.cleared"))).not.toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: /Local mechanics lecture/ })).toBeInTheDocument();
  });

  it("lists each lecture as a table row with its date, counts and review status", async () => {
    await storage.recordConfirmedSignal({ id: "sig-1", lectureId, clientSeq: 1, offsetMs: 5000, acceptedAt: "2026-11-26T10:00:05Z" });
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-26T12:00:00Z"));
    render(view());
    const title = await screen.findByRole("rowheader", { name: /Local mechanics lecture/ });
    expect(title).toHaveTextContent("Physics");
    expect(screen.getByRole("heading", { level: 1, name: label("materials.title") })).toBeInTheDocument();
    expect(screen.getByText("1 lecture")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("gapcards.allTitle") })).toHaveAttribute("href", "/materials/cards");
    const row = title.closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]!.querySelector("time")).toHaveAttribute("dateTime", "2026-11-26T10:00:00Z");
    expect(cells[1]).toHaveTextContent("1");
    expect(cells[2]).toHaveTextContent("0");
    expect(cells[3]).toHaveTextContent("Open until 27 Nov");
    expect(within(row).getByRole("link", { name: label("learning.replay") })).toHaveAttribute("href", `/replay/${lectureId}`);
    expect(within(row).getByRole("link", { name: label("learning.cards") })).toHaveAttribute("href", `/materials/${lectureId}`);
  });

  it("marks an expired review as closed and offers no dead link to it", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-01T00:00:00Z"));
    render(view());
    const row = (await screen.findByRole("rowheader", { name: /Local mechanics lecture/ })).closest("tr")!;
    expect(within(row).getByText(label("library.closed"))).toBeInTheDocument();
    expect(within(row).queryByRole("link", { name: label("learning.replay") })).not.toBeInTheDocument();
    expect(within(row).getByRole("link", { name: label("learning.cards") })).toBeInTheDocument();
  });
});
