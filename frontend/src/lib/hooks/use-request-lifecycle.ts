"use client";

import { useEffect, useMemo, useRef } from "react";

export type RequestLifecycle = {
  /** Starts a request in a named slot and aborts the previous one in that slot. */
  begin: (slot?: string) => AbortController;
  /** Forgets a finished request. Returns false when the slot already holds a newer one. */
  release: (slot: string, request: AbortController) => boolean;
  /** Aborts every in-flight request, e.g. when protected state is cleared. */
  abortAll: () => void;
  /** True while the component is mounted and the request was not aborted. */
  isLive: (request: AbortController) => boolean;
};

/**
 * Request Management: owns the `AbortController`s of a screen and the "is this
 * screen still mounted" flag, so a late response can never update (or restore)
 * state that was cleared, replaced or unmounted. All requests are aborted on
 * unmount. The returned object is stable between renders.
 */
export function useRequestLifecycle(): RequestLifecycle {
  const mounted = useRef(false);
  const slots = useRef(new Map<string, AbortController>());

  const lifecycle = useMemo<RequestLifecycle>(() => ({
    begin: (slot = "default") => {
      slots.current.get(slot)?.abort();
      const request = new AbortController();
      slots.current.set(slot, request);
      return request;
    },
    release: (slot, request) => {
      if (slots.current.get(slot) !== request) return false;
      slots.current.delete(slot);
      return true;
    },
    abortAll: () => {
      for (const request of slots.current.values()) request.abort();
    },
    isLive: (request) => mounted.current && !request.signal.aborted,
  }), []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      lifecycle.abortAll();
    };
  }, [lifecycle]);

  return lifecycle;
}
