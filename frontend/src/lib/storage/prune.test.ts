import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as storage from "@/lib/storage/db";
import { pruneDeletedLectures } from "@/lib/storage/prune";
import { apiFailure, json, stubFetch } from "@/test/api-mocks";

const session = (lectureId: string, title: string) => ({
  lectureId, joinCode: "TEST01", signalToken: "s", replayToken: "r",
  lecture: { id: lectureId, title, course_title: "Physics", status: "ended" as const, language: "en" as const },
  wsUrl: "ws://localhost/ws", joinedAt: "2026-11-26T10:00:00Z", signalTokenExpiresAt: "2026-11-26T11:00:00Z",
  replayTokenExpiresAt: "2026-11-27T10:00:00Z", nextSeq: 1, cooldownUntil: 0,
});

beforeEach(async () => {
  await storage.resetLocalDbForTests();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("daris-local-v1");
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
  });
  await storage.saveSession(session("gone", "Deleted lecture"));
  await storage.saveStoredGapCards("gone", [{ id: "card", lectureId: "gone", front: "f", quote: "q", offsetMs: 1, createdAt: "2026-11-26T10:00:00Z" }]);
});
afterEach(() => vi.unstubAllGlobals());

describe("pruneDeletedLectures", () => {
  it("forgets the lecture and its cards on available: false", async () => {
    stubFetch(() => json({ lecture_id: "gone", available: false }));
    expect(await pruneDeletedLectures(["gone"])).toEqual([{ lectureId: "gone", title: "Deleted lecture" }]);
    expect(await storage.getSession("gone")).toBeFalsy();
    expect(await storage.listStoredGapCards("gone")).toEqual([]);
  });

  it.each([
    ["available: true", () => json({ lecture_id: "gone", available: true })],
    ["network error", () => Promise.reject(new TypeError("offline"))],
    ["404 from a backend without the endpoint", () => apiFailure(404)],
    ["missing field", () => json({})],
    ["string false", () => json({ available: "false" })],
    ["HTML instead of JSON", () => new Response("<html></html>", { status: 200 })],
  ])("keeps local data: %s", async (_name, respond) => {
    stubFetch(respond as () => Response);
    expect(await pruneDeletedLectures(["gone"])).toEqual([]);
    expect(await storage.getSession("gone")).toBeTruthy();
  });

  it("checks each lecture separately and removes only the deleted one", async () => {
    await storage.saveSession(session("kept", "Kept lecture"));
    const transport = stubFetch((url) => json({ available: !url.pathname.includes("/gone/") }));
    await pruneDeletedLectures(["kept", "gone"]);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(await storage.getSession("kept")).toBeTruthy();
    expect(await storage.getSession("gone")).toBeFalsy();
  });
});
