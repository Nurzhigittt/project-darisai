import type { LocalSession } from "./db";

/**
 * Replay access needs a replay token that has not expired. An unreadable expiry
 * date counts as expired. `now` lets render code stay pure.
 */
export function hasValidReplayAccess(
  session: LocalSession | null | undefined,
  now: number = Date.now(),
): session is LocalSession {
  if (!session?.replayToken) return false;
  return new Date(session.replayTokenExpiresAt).getTime() > now;
}

/** The signal token's expiry has passed. An unreadable expiry is not treated as expired. */
export function isSignalTokenExpired(session: Pick<LocalSession, "signalTokenExpiresAt">, now: number = Date.now()): boolean {
  return new Date(session.signalTokenExpiresAt).getTime() <= now;
}
