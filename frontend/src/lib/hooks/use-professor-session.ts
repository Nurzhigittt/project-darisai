"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isUnauthorized } from "@/lib/api/errors";
import {
  clearProfessorSession,
  getProfessorSession,
  PROFESSOR_SESSION_KEY,
  type ProfessorSession,
} from "@/lib/auth/professor";

import type { RequestLifecycle } from "./use-request-lifecycle";

/**
 * Session Management for screens that read the professor session once and
 * redirect to the login page when it is missing or rejected by the server.
 */
export function useProfessorSession() {
  const router = useRouter();

  /** Ends the session and sends the professor to the login page. */
  const expireSession = useCallback(() => {
    clearProfessorSession();
    router.replace("/login");
  }, [router]);

  /** The stored session, or `null` after redirecting to the login page. */
  const requireSession = useCallback((): ProfessorSession | null => {
    const session = getProfessorSession();
    if (!session) router.replace("/login");
    return session;
  }, [router]);

  /** Handles a 401 from the API. Returns true when the error was a 401. */
  const handleUnauthorized = useCallback((error: unknown): boolean => {
    if (!isUnauthorized(error)) return false;
    expireSession();
    return true;
  }, [expireSession]);

  /** Voluntary sign-out. */
  const signOut = useCallback((destination = "/") => {
    clearProfessorSession();
    router.replace(destination);
  }, [router]);

  return useMemo(
    () => ({ requireSession, expireSession, handleUnauthorized, signOut }),
    [requireSession, expireSession, handleUnauthorized, signOut],
  );
}

type ProtectedSessionOptions = {
  requests: RequestLifecycle;
  /**
   * Clears everything a previous account could have left on screen (data, drafts,
   * capability links, busy flags) and aborts its requests. Must be a stable callback.
   */
  reset: () => void;
};

/**
 * Session Management for screens that show or change protected data and must
 * never mix two accounts: the session is bound to the loaded data, a different
 * token (new login in this or another tab) resets the screen and reloads under
 * the new session, and a missing session expires the screen.
 *
 * Usage: `acquire()` before a read, `current()` before a change, and `isCurrent()`
 * after every `await` before touching state. Re-run the load effect when
 * `revision` changes.
 */
export function useProtectedProfessorSession({ requests, reset }: ProtectedSessionOptions) {
  const router = useRouter();
  const token = useRef<string | null>(null);
  const [revision, setRevision] = useState(0);

  const expire = useCallback(() => {
    reset();
    token.current = null;
    clearProfessorSession();
    router.replace("/login");
  }, [reset, router]);

  const reconcile = useCallback(() => {
    reset();
    const session = getProfessorSession();
    if (!session) { expire(); return; }
    // Keep the new login, but never reuse the previous account's data or drafts.
    token.current = session.accessToken;
    setRevision((value) => value + 1);
  }, [reset, expire]);

  /** Session for a new read. Adopts the stored token and resets state from another account. */
  const acquire = useCallback((): ProfessorSession | null => {
    const session = getProfessorSession();
    if (!session) { expire(); return null; }
    if (token.current && token.current !== session.accessToken) reset();
    token.current = session.accessToken;
    return session;
  }, [expire, reset]);

  /** Session for a change. It must still be the one the loaded data belongs to. */
  const current = useCallback((): ProfessorSession | null => {
    const session = getProfessorSession();
    if (!session) { expire(); return null; }
    if (session.accessToken !== token.current) { reconcile(); return null; }
    return session;
  }, [expire, reconcile]);

  /** After an `await`: still mounted, not aborted and still the same account. */
  const isCurrent = useCallback((request: AbortController, session: ProfessorSession): boolean => {
    if (!requests.isLive(request)) return false;
    if (getProfessorSession()?.accessToken !== session.accessToken) { reconcile(); return false; }
    return true;
  }, [requests, reconcile]);

  /** Handles a 401 from the API. Returns true when the error was a 401. */
  const handleUnauthorized = useCallback((error: unknown): boolean => {
    if (!isUnauthorized(error)) return false;
    expire();
    return true;
  }, [expire]);

  // Another tab signed out or switched account.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PROFESSOR_SESSION_KEY && event.key !== null) return;
      if (getProfessorSession()?.accessToken !== token.current) reconcile();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [reconcile]);

  return { revision, acquire, current, isCurrent, handleUnauthorized, expire, reconcile };
}
