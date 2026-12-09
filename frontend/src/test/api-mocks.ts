import { vi } from "vitest";

import { saveProfessorSession } from "@/lib/auth/professor";

export const professorToken = "test-professor-access-token";

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export function apiFailure(status: number, code = "TEST_ERROR"): Response {
  return json({ error: { code, message: "Internal error detail should not be displayed." } }, status);
}

export function signInProfessor(token = professorToken): void {
  saveProfessorSession({
    accessToken: token,
    professorId: "professor-test",
    name: "Test Professor",
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
  });
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

/** Replaces only `fetch`, so tests exercise the real API client (auth header, URL, parsing). */
export function stubFetch(handler: Handler) {
  const transport = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return handler(url, init);
  });
  vi.stubGlobal("fetch", transport);
  return transport;
}

export function authorizationOf(call: Parameters<typeof fetch> | undefined): string | undefined {
  const headers = call?.[1]?.headers as Record<string, string> | undefined;
  return headers?.Authorization;
}
