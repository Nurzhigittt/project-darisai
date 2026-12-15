"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

const readBrowser = () => navigator.onLine;
// Server render and hydration assume a connection until the browser says otherwise.
const readServer = () => true;
// The offline fallback page is served from cache when there is no network, so its
// pre-rendered HTML must start from "offline" instead.
const readServerOffline = () => false;

/** One-off check for code that runs outside React (effects, handlers). */
export function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine;
}

/**
 * Offline State Management: `true` while the browser reports a connection.
 * Re-renders on the `online` / `offline` events, so a screen can disable
 * network actions when the connection is lost and resume when it returns.
 */
export function useOnlineStatus({ assumeOffline = false }: { assumeOffline?: boolean } = {}): boolean {
  return useSyncExternalStore(subscribe, readBrowser, assumeOffline ? readServerOffline : readServer);
}
