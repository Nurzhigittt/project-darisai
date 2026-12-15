import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

/** Loads public/sw.js with a stand-in worker scope and returns its event handlers. */
function loadWorker(storedLocale: string | null, browserLanguage = "en-US") {
  const handlers: Record<string, Handler> = {};
  const self = {
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    navigator: { language: browserLanguage },
    location: { origin: "http://localhost:3000" },
  };
  const caches = {
    match: vi.fn(async (key: unknown) =>
      key === "/__daris-locale" && storedLocale ? new Response(storedLocale) : undefined,
    ),
    open: vi.fn(async () => ({ put: vi.fn(async () => {}) })),
  };
  const offlineFetch = vi.fn(async () => {
    throw new TypeError("offline");
  });
  const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
  new Function("self", "caches", "fetch", source)(self, caches, offlineFetch);
  return handlers;
}

async function navigateOffline(handlers: Record<string, Handler>): Promise<string> {
  let response: Promise<Response> | undefined;
  handlers.fetch?.({
    request: { method: "GET", url: "http://localhost:3000/courses", mode: "navigate" },
    respondWith: (value: Promise<Response>) => {
      response = value;
    },
  });
  if (!response) throw new Error("the worker did not answer the navigation");
  return (await response).text();
}

describe("service worker offline page", () => {
  it("speaks the language the reader chose in the app", async () => {
    const html = await navigateOffline(loadWorker("kk"));
    expect(html).toContain('<html lang="kk">');
    expect(html).toContain("Сіз офлайнсыз");
    expect(html).toContain('href="/materials"');
    expect(html).not.toContain("<script");
  });

  it("falls back to the browser language before the app has reported one", async () => {
    const html = await navigateOffline(loadWorker(null, "ru-RU"));
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain("Вы офлайн");
  });
});
