/* DärisAI app-shell service worker. API responses and credentials are never cached. */
const CACHE = "daris-shell-v10";
const LOCALE_KEY = "/__daris-locale";
const SHELL = [
  "/",
  "/offline",
  "/manifest.webmanifest",
  "/icons/daris-192.png",
  "/icons/daris-512.png",
  "/brand/logo.svg",
  "/brand/logo-dark.svg",
  "/brand/mark.svg",
  "/brand/mark-dark.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  // The app reports the reader's language so the offline page can speak it.
  if (event.data && event.data.type === "LOCALE" && OFFLINE_COPY[event.data.locale]) {
    event.waitUntil(
      caches.open(CACHE).then((cache) => cache.put(LOCALE_KEY, new Response(event.data.locale))),
    );
  }
});

const OFFLINE_COPY = {
  en: {
    title: "You are offline",
    body: "This page is not saved on this device yet. Reconnect and try again. Live signals need a connection.",
    retry: "Try again",
    home: "Home",
    materials: "My saved materials",
  },
  ru: {
    title: "Вы офлайн",
    body: "Эта страница ещё не сохранена на устройстве. Подключитесь к сети и попробуйте снова. Для сигналов на лекции нужна связь.",
    retry: "Попробовать снова",
    home: "На главную",
    materials: "Мои сохранённые материалы",
  },
  kk: {
    title: "Сіз офлайнсыз",
    body: "Бұл бет құрылғыда әлі сақталмаған. Желіге қосылып, қайталап көріңіз. Дәрістегі сигналдарға байланыс керек.",
    retry: "Қайталап көру",
    home: "Басты бет",
    materials: "Сақталған материалдарым",
  },
};

async function readerLocale() {
  const stored = await caches.match(LOCALE_KEY);
  const locale = stored ? await stored.text() : "";
  if (OFFLINE_COPY[locale]) return locale;
  const browser = (self.navigator.language || "").toLowerCase();
  if (browser.startsWith("ru")) return "ru";
  if (browser.startsWith("kk") || browser.startsWith("kz")) return "kk";
  return "en";
}

/** A self-contained page: no scripts or chunks to load, so it works with nothing else cached. */
async function offlinePage() {
  const locale = await readerLocale();
  const copy = OFFLINE_COPY[locale];
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${copy.title} · DärisAI</title><style>
:root{color-scheme:light dark;--bg:#EAF2EF;--surface:#FFFFFF;--ink:#122C34;--muted:#4E6870;--primary:#912F56;--on-primary:#FFFFFF;--border:#C8D8D5}
@media (prefers-color-scheme:dark){:root{--bg:#122C34;--surface:#1B3842;--ink:#EAF2EF;--muted:#B0CBC2;--primary:#FF70A6;--on-primary:#122C34;--border:#3D5B64}}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font:16px/1.6 "IBM Plex Sans",system-ui,sans-serif}
main{width:min(100%,520px);padding:40px 32px;border:1px solid var(--border);border-radius:28px;background:var(--surface);text-align:center}
.mark{font:700 20px/1 Geologica,system-ui,sans-serif;letter-spacing:-.04em}h1{margin:28px 0 0;font:700 clamp(1.8rem,6vw,2.4rem)/1.1 "Source Serif 4",Georgia,serif;letter-spacing:-.02em}
p{margin:12px 0 0;color:var(--muted)}nav{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:28px}
a{display:inline-flex;min-height:48px;align-items:center;padding:0 22px;border-radius:14px;font-weight:600;text-decoration:none}
.primary{background:var(--primary);color:var(--on-primary)}.quiet{border:1px solid var(--border);color:var(--ink)}a:focus-visible{outline:3px solid var(--primary);outline-offset:3px}
</style></head><body><main><div class="mark">DärisAI</div><h1>${copy.title}</h1><p>${copy.body}</p><nav><a class="primary" href="">${copy.retry}</a><a class="quiet" href="/materials">${copy.materials}</a><a class="quiet" href="/">${copy.home}</a></nav></main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

function isCacheableAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest"
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || offlinePage();
        }),
    );
    return;
  }

  if (isCacheableAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          }),
      ),
    );
  }
});
