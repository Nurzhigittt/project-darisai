"use client";

import { useEffect } from "react";

import { useI18n } from "@/lib/i18n";

export function ServiceWorkerRegister() {
  const { locale } = useI18n();

  // Tell the worker the reader's language: its offline page is built without the app.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;
    void navigator.serviceWorker.ready
      .then((registration) => registration.active?.postMessage({ type: "LOCALE", locale }))
      .catch(() => {});
  }, [locale]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Installability is progressive; ordinary browser use works without it.
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
