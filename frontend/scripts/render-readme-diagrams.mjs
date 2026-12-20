// Render the current README diagrams. Run from frontend/:
//   node scripts/render-readme-diagrams.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const brand = path.join(root, "brand");
const out = path.join(brand, "diagrams");
fs.mkdirSync(out, { recursive: true });

const COMMON = `
<base href="${pathToFileURL(brand).href}/">
<style>
@font-face{font-family:Geo;src:url("fonts/geologica.woff2") format("woff2");font-weight:100 900;font-display:block}
@font-face{font-family:Plex;src:url("fonts/plex.woff2") format("woff2");font-weight:400;font-display:block}
@font-face{font-family:Plex;src:url("fonts/plex-medium.woff2") format("woff2");font-weight:500;font-display:block}
*{box-sizing:border-box}html,body{margin:0;width:1600px;overflow:hidden}
body{font-family:Plex,Arial,sans-serif;color:#122C34;background:#EAF2EF}
.page{position:relative;width:1600px;min-height:100vh;overflow:hidden;padding:46px 62px 40px;background:
 radial-gradient(ellipse 720px 460px at 92% 5%,rgba(255,112,166,.17),transparent 68%),
 radial-gradient(ellipse 620px 480px at 2% 100%,rgba(34,72,112,.09),transparent 70%),#EAF2EF}
.page:before{content:"";position:absolute;inset:0;background-image:radial-gradient(circle,#122C34 1.2px,transparent 1.5px);background-size:25px 25px;opacity:.055;mask-image:linear-gradient(120deg,#000,transparent 65%)}
.top,main,.foot{position:relative;z-index:1}
.top{display:flex;align-items:center;justify-content:space-between}
.brand{display:flex;align-items:center;gap:11px;font-family:Geo;font-size:22px;font-weight:650;letter-spacing:-.04em}
.brand img{height:36px;width:auto;display:block}
.pill{font-family:Geo;font-size:10px;font-weight:650;letter-spacing:.16em;text-transform:uppercase;color:#912F56;border:1px solid rgba(18,44,52,.13);background:rgba(255,255,255,.55);border-radius:999px;padding:9px 14px}
.eyebrow{font-family:Geo;font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:650;color:#912F56;margin-top:29px}
h1{font-family:Geo;font-weight:600;font-size:48px;line-height:1.04;letter-spacing:-.045em;margin:10px 0 9px}
.lede{font-size:17px;line-height:1.5;color:#4E6870;margin:0;max-width:960px}
.foot{display:flex;justify-content:space-between;gap:24px;align-items:center;margin-top:23px;font-size:11px;color:#4E6870}
.foot b{color:#122C34;font-weight:500}
.card{background:rgba(255,255,255,.68);border:1px solid #C8D8D5;border-radius:20px;box-shadow:0 18px 50px -42px rgba(18,44,52,.45)}
</style>`;

const header = `<div class="top"><div class="brand"><img src="../frontend/public/brand/logo.svg" alt="DärisAI"></div><div class="pill">PRODUCT NOTES · 2026</div></div>`;
const footer = `<div class="foot"><span><b>Local-first intelligence.</b> Human-centered education.</span><span>No student accounts · Open source · MIT</span></div>`;

const workflow = `<!doctype html><html lang="en"><head><meta charset="utf-8">${COMMON}</head><body><div class="page">
${header}
<main><div class="eyebrow">The product loop</div><h1>From a tap to a clearer room.</h1>
<p class="lede">Five steps turn one quiet Signal into a professor-visible moment. No student identity enters the loop, and no LLM sits in the hot path.</p>
<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:15px;margin-top:36px">
  <div class="card" style="padding:22px 20px;min-height:255px;display:flex;flex-direction:column"><span style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.08em;color:#912F56">01 · JOIN</span><span style="width:39px;height:39px;border-radius:13px;background:#F5E8ED;display:grid;place-items:center;color:#912F56;font-family:Geo;font-weight:650;font-size:18px;margin-top:17px">↗</span><h2 style="font-family:Geo;font-size:21px;line-height:1.15;letter-spacing:-.025em;margin:15px 0 8px">Open a link</h2><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:0">Six characters. No account, install or microphone.</p></div>
  <div class="card" style="padding:22px 20px;min-height:255px;display:flex;flex-direction:column"><span style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.08em;color:#912F56">02 · SIGNAL</span><span style="width:39px;height:39px;border-radius:13px;background:#F5E8ED;display:grid;place-items:center;color:#912F56;font-family:Geo;font-weight:650;font-size:16px;margin-top:17px">●</span><h2 style="font-family:Geo;font-size:21px;line-height:1.15;letter-spacing:-.025em;margin:15px 0 8px">One tap</h2><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:0">“I don’t understand” is one quiet, rate-limited action.</p></div>
  <div class="card" style="padding:22px 20px;min-height:255px;display:flex;flex-direction:column"><span style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.08em;color:#912F56">03 · WINDOW</span><span style="width:39px;height:39px;border-radius:13px;background:#F5E8ED;display:grid;place-items:center;color:#912F56;font-family:Geo;font-weight:650;font-size:18px;margin-top:17px">≈</span><h2 style="font-family:Geo;font-size:21px;line-height:1.15;letter-spacing:-.025em;margin:15px 0 8px">20-second window</h2><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:0">Redis atomically deduplicates and updates aggregate counts.</p></div>
  <div class="card" style="padding:22px 20px;min-height:255px;display:flex;flex-direction:column;background:#912F56;border-color:#912F56;color:#fff"><span style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.08em;color:#FFD6E5">04 · RIPPLE</span><span style="width:39px;height:39px;border-radius:13px;background:rgba(255,255,255,.12);display:grid;place-items:center;color:#FFD6E5;font-family:Geo;font-weight:650;font-size:18px;margin-top:17px">◌</span><h2 style="font-family:Geo;font-size:21px;line-height:1.15;letter-spacing:-.025em;margin:15px 0 8px">Deterministic Ripple</h2><p style="font-size:13px;line-height:1.55;color:#F5E8ED;margin:0">EWMA and hysteresis, capped at two broadcasts per second.</p></div>
  <div class="card" style="padding:22px 20px;min-height:255px;display:flex;flex-direction:column"><span style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.08em;color:#912F56">05 · CLARITY</span><span style="width:39px;height:39px;border-radius:13px;background:#F5E8ED;display:grid;place-items:center;color:#912F56;font-family:Geo;font-weight:650;font-size:18px;margin-top:17px">✓</span><h2 style="font-family:Geo;font-size:21px;line-height:1.15;letter-spacing:-.025em;margin:15px 0 8px">A moment to revisit</h2><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:0">The room, not an individual, becomes visible to the professor.</p></div>
</div>
<div style="display:flex;gap:12px;margin-top:25px;font-size:12px;color:#4E6870"><span class="card" style="padding:12px 16px;border-radius:999px">No student accounts</span><span class="card" style="padding:12px 16px;border-radius:999px">No microphones</span><span class="card" style="padding:12px 16px;border-radius:999px">No individual signal history</span><span class="card" style="padding:12px 16px;border-radius:999px">Small groups stay hidden</span></div>
</main>${footer}</div></body></html>`;

const signal = `<!doctype html><html lang="en"><head><meta charset="utf-8">${COMMON}</head><body><div class="page" style="min-height:820px">
${header}
<main><div class="eyebrow">Signal → Ripple</div><h1>Signal becomes Ripple — not a scoreboard.</h1>
<p class="lede">The realtime path is deterministic, browser-free and independently testable. It computes a room-level state from aggregate signals only.</p>
<div style="display:grid;grid-template-columns:1.05fr .9fr .9fr;gap:16px;margin-top:33px">
  <div style="display:grid;gap:12px">
    <div class="card" style="padding:18px 20px"><div style="font-family:Geo;font-size:11px;letter-spacing:.1em;color:#912F56;font-weight:650">01 · AGGREGATE WINDOW</div><div style="font-family:Geo;font-size:23px;letter-spacing:-.03em;margin-top:5px">20 s signals · 60 s active set</div><p style="font-size:13px;line-height:1.5;color:#4E6870;margin:5px 0 0">Threshold <b style="color:#122C34">max(3, ceil(0.15 × active))</b>. A cooldown and idempotency key make retries harmless.</p></div>
    <div class="card" style="padding:18px 20px"><div style="font-family:Geo;font-size:11px;letter-spacing:.1em;color:#912F56;font-weight:650">02 · SMOOTH + HYSTERESIS</div><div style="font-family:Geo;font-size:23px;letter-spacing:-.03em;margin-top:5px">EWMA α = 0.4</div><p style="font-size:13px;line-height:1.5;color:#4E6870;margin:5px 0 0">Raw intensity and smoothed intensity are bounded; state changes are damped, not jumpy.</p></div>
    <div class="card" style="padding:18px 20px"><div style="font-family:Geo;font-size:11px;letter-spacing:.1em;color:#912F56;font-weight:650">03 · PUBLISH</div><div style="font-family:Geo;font-size:23px;letter-spacing:-.03em;margin-top:5px">≤ 2 broadcasts per second</div><p style="font-size:13px;line-height:1.5;color:#4E6870;margin:5px 0 0">Redis Pub/Sub fans out to the local WebSocket registry. Redis is not a student record.</p></div>
  </div>
  <div class="card" style="padding:24px 23px;position:relative;overflow:hidden"><div style="font-family:Geo;font-size:11px;letter-spacing:.12em;color:#912F56;font-weight:650">ROOM STATE</div><div style="font-family:Geo;font-size:25px;letter-spacing:-.035em;margin-top:10px">What the professor sees</div>
    <div style="display:grid;gap:9px;margin-top:19px">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #DCE8E4;padding-bottom:9px;font-size:13px"><span>Connected</span><span style="color:#4E6870">students in the room</span></div>
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #DCE8E4;padding-bottom:9px;font-size:13px"><span>Rising</span><span style="color:#4E6870">more signals arriving</span></div>
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #DCE8E4;padding-bottom:9px;font-size:13px"><span>Cluster</span><span style="color:#4E6870">a moment to revisit</span></div>
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #DCE8E4;padding-bottom:9px;font-size:13px"><span>Recovering</span><span style="color:#4E6870">signals decreasing</span></div>
    </div>
    <svg viewBox="0 0 390 120" style="width:100%;height:auto;margin-top:14px" aria-hidden="true"><path d="M4 93 C42 93 48 61 82 64 S126 93 154 76 S194 19 226 38 S268 84 298 70 S344 48 386 55" fill="none" stroke="#912F56" stroke-width="4" stroke-linecap="round"/><circle cx="226" cy="38" r="8" fill="#FF70A6"/><path d="M4 112H386" stroke="#C8D8D5" stroke-width="1"/></svg>
  </div>
  <div style="display:grid;gap:12px">
    <div class="card" style="padding:22px;background:#122C34;border-color:#122C34;color:#EAF2EF"><div style="font-family:Geo;font-size:11px;letter-spacing:.12em;color:#FF70A6;font-weight:650">BY DESIGN</div><div style="font-family:Geo;font-size:24px;letter-spacing:-.035em;margin-top:8px">What never enters</div><ul style="font-size:13px;line-height:1.8;color:#B0CBC2;margin:12px 0 0;padding-left:18px"><li>Names, emails or student accounts</li><li>A chat feed or leaderboard</li><li>An individual signal timeline</li><li>An LLM on the realtime path</li></ul></div>
    <div class="card" style="padding:20px 22px"><div style="font-family:Geo;font-size:11px;letter-spacing:.12em;color:#912F56;font-weight:650">SILENCE IS NOT UNDERSTANDING</div><p style="font-size:14px;line-height:1.55;color:#4E6870;margin:8px 0 0">Few signals read as <b style="color:#122C34">few_signals</b>. A small room is <b style="color:#122C34">insufficient_participation</b>, never universal clarity.</p></div>
  </div>
</div>
</main>${footer}</div></body></html>`;

const architecture = `<!doctype html><html lang="en"><head><meta charset="utf-8">${COMMON}</head><body><div class="page" style="min-height:900px">
${header}
<main><div class="eyebrow">System architecture</div><h1>Small enough to reason about.</h1>
<p class="lede">A modular monolith behind Caddy, with two stateful dependencies and one background worker. The realtime evaluator runs in the API process; one API worker is the supported shape.</p>
<div style="display:grid;grid-template-columns:1fr;gap:11px;margin-top:26px">
  <div class="card" style="padding:15px 18px;display:flex;align-items:center;gap:20px"><span style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#912F56;width:92px">CLIENTS</span><span style="font-size:14px"><b>Student PWA</b> · join by six-character code · no account · IndexedDB stays on this device</span><span style="margin-left:auto;font-size:14px"><b>Professor workspace</b> · invite login · live room · review and publish</span></div>
  <div style="text-align:center;color:#912F56;font-size:18px;line-height:.5">↓ HTTPS / WSS ↓</div>
  <div class="card" style="padding:15px 18px;display:flex;align-items:center;gap:20px;background:#912F56;border-color:#912F56;color:#fff"><span style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#FFD6E5;width:92px">EDGE</span><b style="font-family:Geo;font-size:19px;font-weight:600">Caddy</b><span style="color:#F5E8ED;font-size:13px">automatic TLS · HSTS · one public origin · upgrades /ws without buffering</span><span style="margin-left:auto;font-family:Geo;font-size:12px;color:#FFD6E5">:443</span></div>
  <div style="text-align:center;color:#912F56;font-size:18px;line-height:.5">↓ internal network ↓</div>
  <div style="display:grid;grid-template-columns:1.05fr 1.35fr .9fr;gap:12px">
    <div class="card" style="padding:19px"><div style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#912F56">WEB</div><div style="font-family:Geo;font-size:24px;letter-spacing:-.035em;margin-top:5px">Next.js 16</div><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:6px 0 0">App Router · PWA shell · EN / RU / KK · local-first study cards</p></div>
    <div class="card" style="padding:19px"><div style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#912F56">APPLICATION</div><div style="font-family:Geo;font-size:24px;letter-spacing:-.035em;margin-top:5px">FastAPI + WebSocket gateway</div><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:6px 0 0">scoped student tokens · 20 s Ripple evaluator · Replay, GapCards, BriefNext, Handoff · one API worker</p></div>
    <div class="card" style="padding:19px"><div style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#912F56">BACKGROUND</div><div style="font-family:Geo;font-size:24px;letter-spacing:-.035em;margin-top:5px">Materials worker</div><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:6px 0 0">claim + lease PDF jobs · extract · chunk · embed</p></div>
  </div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
    <div class="card" style="padding:19px 21px"><div style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#912F56">POSTGRESQL 16 + PGVECTOR</div><div style="font-family:Geo;font-size:22px;letter-spacing:-.03em;margin-top:5px">Lecture memory</div><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:6px 0 0">professor identity · courses and lectures · transcript &amp; PDF fragments · aggregate buckets and clusters · insights and approval audit</p></div>
    <div class="card" style="padding:19px 21px"><div style="font-family:Geo;font-size:10px;letter-spacing:.13em;font-weight:650;color:#912F56">REDIS 7</div><div style="font-family:Geo;font-size:22px;letter-spacing:-.03em;margin-top:5px">Short-lived room state</div><p style="font-size:13px;line-height:1.55;color:#4E6870;margin:6px 0 0">TTL windows and cooldowns · token hashes · Pub/Sub fan-out · rate and generation budgets · lecture-scoped keys</p></div>
  </div>
  <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
    <div class="card" style="padding:15px 18px;background:#F5E8ED;border-color:#E6D1DB"><div style="font-family:Geo;font-size:12px;letter-spacing:.08em;font-weight:650;color:#912F56">LOCAL BY DEFAULT</div><div style="font-size:13px;line-height:1.5;margin-top:4px">multilingual E5 small · ONNX CPU · 384-d embeddings</div></div>
    <div class="card" style="padding:15px 18px;background:#E9F0F6;border-color:#CFDDE9"><div style="font-family:Geo;font-size:12px;letter-spacing:.08em;font-weight:650;color:#224870">OPT-IN PROVIDER</div><div style="font-size:13px;line-height:1.5;margin-top:4px">DeepSeek via server-side key · validated JSON only · no automatic provider switch</div></div>
    <div class="card" style="padding:15px 18px;background:#122C34;border-color:#122C34;color:#EAF2EF"><div style="font-family:Geo;font-size:12px;letter-spacing:.08em;font-weight:650;color:#FF70A6">IF UNAVAILABLE</div><div style="font-size:13px;line-height:1.5;margin-top:4px;color:#B0CBC2">quote-based template · <b style="color:#EAF2EF">source=template</b> · never labelled live</div></div>
  </div>
</div>
</main>${footer}</div></body></html>`;

const metrics = `<!doctype html><html lang="en"><head><meta charset="utf-8">${COMMON}</head><body><div class="page" style="min-height:760px">
${header}
<main><div class="eyebrow">CyberKórme evidence · 19 December 2026</div><h1>Verified, with limits.</h1>
<p class="lede">The numbers below are from the current branch’s recorded runs. They are single-environment engineering evidence, not production SLAs — and the gaps stay visible.</p>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:30px">
  <div class="card" style="padding:20px 21px"><div style="font-family:Geo;font-size:48px;font-weight:600;letter-spacing:-.055em;color:#912F56">431</div><div style="font-family:Geo;font-size:12px;font-weight:650;letter-spacing:.07em;margin-top:4px">BACKEND TESTS PASSED</div><div style="font-size:12px;color:#4E6870;margin-top:3px">2 skipped on Windows · Ruff + mypy clean</div></div>
  <div class="card" style="padding:20px 21px"><div style="font-family:Geo;font-size:48px;font-weight:600;letter-spacing:-.055em;color:#912F56">437</div><div style="font-family:Geo;font-size:12px;font-weight:650;letter-spacing:.07em;margin-top:4px">FRONTEND UNIT TESTS</div><div style="font-size:12px;color:#4E6870;margin-top:3px">52 files · production build passes</div></div>
  <div class="card" style="padding:20px 21px"><div style="font-family:Geo;font-size:48px;font-weight:600;letter-spacing:-.055em;color:#912F56">46/46</div><div style="font-family:Geo;font-size:12px;font-weight:650;letter-spacing:.07em;margin-top:4px">ADVERSARIAL CASES EXECUTED</div><div style="font-size:12px;color:#4E6870;margin-top:3px">35 deterministic · 6 mock · 5 API</div></div>
  <div class="card" style="padding:20px 21px"><div style="font-family:Geo;font-size:48px;font-weight:600;letter-spacing:-.055em;color:#912F56">40 × 2</div><div style="font-family:Geo;font-size:12px;font-weight:650;letter-spacing:.07em;margin-top:4px">SYNTHETIC STUDENTS · REAL WSS</div><div style="font-size:12px;color:#4E6870;margin-top:3px">40 accepted signals per cycle · old Replay token → 401</div></div>
</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px">
  <div class="card" style="padding:18px 21px;display:flex;align-items:center;justify-content:space-between;gap:15px"><div><div style="font-family:Geo;font-size:36px;font-weight:600;letter-spacing:-.045em">19 / 22</div><div style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.07em;margin-top:3px">PLAYWRIGHT E2E PASSED</div></div><div style="font-size:12px;line-height:1.5;color:#4E6870;max-width:250px">3 frontend failures documented: 2 locale/landing checks, 1 fresh-account workflow.</div></div>
  <div class="card" style="padding:18px 21px;background:#F5E8ED;border-color:#E6D1DB;display:flex;align-items:center;gap:18px"><div><div style="font-family:Geo;font-size:36px;font-weight:600;letter-spacing:-.045em">1.0.0</div><div style="font-family:Geo;font-size:11px;font-weight:650;letter-spacing:.07em;margin-top:3px">PGVECTOR RESTORED</div></div><div style="font-size:12px;line-height:1.5;color:#4E6870">220 KB dump · checksum verified · 9 migrations · restore into a clean database passed.</div></div>
</div>
<div style="display:flex;gap:9px;flex-wrap:wrap;margin-top:18px;font-size:12px;color:#4E6870"><span style="border:1px solid #D0B5C0;background:#F5E8ED;border-radius:999px;padding:7px 12px"><b style="color:#122C34">Still blocked:</b> live DeepSeek layer (0 samples — no key) · real VPS deployment</span><span style="border:1px solid #C8D8D5;background:rgba(255,255,255,.6);border-radius:999px;padding:7px 12px">No prompt-injection immunity claim</span><span style="border:1px solid #C8D8D5;background:rgba(255,255,255,.6);border-radius:999px;padding:7px 12px">No zero-hallucination claim</span></div>
</main>${footer}</div></body></html>`;

const jobs = [
  ["workflow.png", workflow, 760],
  ["signal-ripple.png", signal, 820],
  ["axiom-architecture.png", architecture, 900],
  ["metrics.png", metrics, 760],
];
const temporary = path.join(brand, ".diagram-render.html");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
for (const [name, source, height] of jobs) {
  await page.setViewportSize({ width: 1600, height });
  // A file URL, not setContent: a blank page may not load the local logo and fonts.
  fs.writeFileSync(temporary, source);
  await page.goto(pathToFileURL(temporary).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, name), type: "png" });
  console.log("rendered", name);
}
await browser.close();
fs.rmSync(temporary);
