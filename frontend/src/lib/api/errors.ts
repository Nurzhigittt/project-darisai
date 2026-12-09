import { ApiError } from "./client";

/** The server rejected the credentials (expired, revoked or replaced token). */
export function isUnauthorized(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401;
}

/** The request never reached the server (`ApiError` status 0). */
export function isNetworkError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 0;
}

/**
 * After a mutation the outcome is "uncertain" when the server may have applied it
 * even though the client got no usable answer: a transport failure, a 5xx, or a
 * non-ApiError. The caller must then re-read server state and never replay the
 * mutation.
 *
 * `invalidResponse` also treats an unreadable body (`INVALID_RESPONSE`, e.g. an
 * HTML error page from a proxy) as uncertain, whatever the HTTP status.
 */
export function isUncertainOutcome(error: unknown, options: { invalidResponse?: boolean } = {}): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500 || (options.invalidResponse === true && error.code === "INVALID_RESPONSE");
}
