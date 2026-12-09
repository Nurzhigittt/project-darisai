"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Returned by a loader that has nothing to fetch (e.g. the session is missing and a redirect started). */
export const SKIP_REQUEST = Symbol("skip-request");

/** What a loader resolves to: the resource, or `SKIP_REQUEST`. */
export type RequestResult<T> = T | typeof SKIP_REQUEST;

type Options<T> = {
  /** Side effect for a successful response, before it is stored. */
  onSuccess?: (data: T) => void;
  /** Return true when the error was handled (e.g. a 401 redirect); `error` then stays false. */
  handleError?: (error: unknown) => boolean;
};

/**
 * Request Management for screens that load one resource: `loading` / `error` /
 * `data` state, a result that is dropped once it is superseded or the screen is
 * gone, and `reload()`. `load` runs on mount and whenever its identity changes,
 * so memoize it with `useCallback` and list what it depends on (e.g. the lecture
 * id). `onSuccess` and `handleError` are read when a response arrives and never
 * trigger a reload, so they need no memoization.
 */
export function useApiResource<T>(load: () => Promise<RequestResult<T>>, options: Options<T> = {}) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const callbacks = useRef(options);
  useEffect(() => { callbacks.current = options; });

  const run = useCallback(async () => {
    const id = ++generation.current;
    const isLatest = () => generation.current === id;
    let skipped = false;
    setLoading(true);
    setError(false);
    try {
      const result = await load();
      if (!isLatest()) return;
      if (result === SKIP_REQUEST) { skipped = true; return; }
      callbacks.current.onSuccess?.(result);
      setData(result);
    } catch (caught) {
      if (!isLatest()) return;
      if (!callbacks.current.handleError?.(caught)) setError(true);
    } finally {
      if (isLatest() && !skipped) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void run();
    // A newer run, a changed loader or unmounting invalidates the pending result.
    return () => { generation.current += 1; };
  }, [run]);

  return { data, loading, error, reload: run };
}
