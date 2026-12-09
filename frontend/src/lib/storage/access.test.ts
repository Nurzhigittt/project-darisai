import { describe, expect, it } from "vitest";

import { hasValidReplayAccess, isSignalTokenExpired } from "./access";
import type { LocalSession } from "./db";

const now = Date.parse("2026-11-26T12:00:00Z");
const session = (overrides: Partial<LocalSession> = {}) => ({
  replayToken: "replay-token",
  replayTokenExpiresAt: "2026-11-27T12:00:00Z",
  signalTokenExpiresAt: "2026-11-26T13:00:00Z",
  ...overrides,
}) as LocalSession;

describe("student access checks", () => {
  it("accepts a replay token that has not expired", () => {
    expect(hasValidReplayAccess(session(), now)).toBe(true);
  });

  it("rejects a missing session, an empty token, an expired token and an unreadable date", () => {
    expect(hasValidReplayAccess(null, now)).toBe(false);
    expect(hasValidReplayAccess(undefined, now)).toBe(false);
    expect(hasValidReplayAccess(session({ replayToken: "" }), now)).toBe(false);
    expect(hasValidReplayAccess(session({ replayTokenExpiresAt: "2026-11-26T12:00:00Z" }), now)).toBe(false);
    expect(hasValidReplayAccess(session({ replayTokenExpiresAt: "not a date" }), now)).toBe(false);
  });

  it("detects an expired signal token", () => {
    expect(isSignalTokenExpired(session(), now)).toBe(false);
    expect(isSignalTokenExpired(session({ signalTokenExpiresAt: "2026-11-26T12:00:00Z" }), now)).toBe(true);
    expect(isSignalTokenExpired(session({ signalTokenExpiresAt: "2026-11-26T11:00:00Z" }), now)).toBe(true);
  });
});
