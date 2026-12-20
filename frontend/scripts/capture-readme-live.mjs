// Capture a real live Signal -> Ripple session plus student/replay screens.
// Start scripts/loadtest.py first, then pass its live lecture id and join code:
// README_LIVE_ID=... README_JOIN_CODE=... node scripts/capture-readme-live.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const base = process.env.README_BASE_URL ?? "http://127.0.0.1:3000";
const api = process.env.README_API_URL ?? "http://127.0.0.1:8000";
const invite = process.env.README_INVITE ?? "DARIS-TEACH-2026";
const lectureId = process.env.README_LIVE_ID;
const joinCode = process.env.README_JOIN_CODE;
if (!lectureId || !joinCode) throw new Error("README_LIVE_ID and README_JOIN_CODE are required");
const out = process.env.README_SHOT_DIR ?? path.join(root, "brand/readme/raw");
fs.mkdirSync(out, { recursive: true });

async function themeContext(browser, options = {}, theme = "light") {
  const ctx = await browser.newContext({ locale: "en-US", ...options });
  await ctx.addInitScript(
    ({ theme }) => {
      localStorage.setItem("daris.locale", "ru");
      localStorage.setItem("daris.theme", theme);
    },
    { theme },
  );
  return ctx;
}

async function settle(page, ms = 800) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(ms);
}

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log("captured", name);
}

async function apiLogin() {
  const response = await fetch(api + "/api/v1/auth/professor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite_code: invite }),
  });
  const body = await response.json();
  return body.access_token;
}

const browser = await chromium.launch();
const token = await apiLogin();

// Professor live + fullscreen presentation, using the current production web build.
{
  const ctx = await themeContext(browser, { viewport: { width: 1440, height: 1160 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  await page.goto(base + "/login");
  await page.getByLabel("Инвайт-код").fill(invite);
  await page.getByRole("button", { name: "Продолжить" }).click();
  await page.waitForURL(/\/lectures$/, { timeout: 20000 });
  await page.goto(`${base}/lectures/${lectureId}/live`);
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20000 });
  await page.getByText("Пояснение может помочь", {exact:true}).first().waitFor({timeout:155000});
  await settle(page, 1100);
  await shot(page, "professor-live");
  await page.goto(`${base}/lectures/${lectureId}/present`);
  await settle(page, 1800);
  await shot(page, "presentation");
  await ctx.close();
}

// One mobile student joins through the real join page and sends a Signal.
const studentCtx = await themeContext(
  browser,
  { viewport: { width: 390, height: 960 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
);
const student = await studentCtx.newPage();
await student.goto(`${base}/join/${joinCode}`);
await student.getByRole("button", { name: "Войти на лекцию" }).click();
await student.waitForURL(new RegExp(`/s/${lectureId}$`), { timeout: 20000 });
await student.getByTestId("signal-button").waitFor({ timeout: 20000 });
await student.waitForFunction(
  () => document.querySelector('[data-testid="signal-button"]')?.getAttribute("data-state") === "ready",
  null,
  { timeout: 20000 },
);
await shot(student, "student-ready");
await student.getByTestId("signal-button").click();
await student.getByText("Сигнал получен").first().waitFor({ timeout: 20000 });
await shot(student, "student-mobile");

// Wait for the synthetic load test to end the lecture; the student page should reflect it.
const deadline = Date.now() + 240_000;
let status = "live";
while (Date.now() < deadline) {
  const response = await fetch(`${api}/api/v1/lectures/${lectureId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.json();
  status = body.status;
  if (status === "ended") break;
  await new Promise((resolve) => setTimeout(resolve, 1500));
}
console.log("final lecture status", status);
if (status !== "ended") {
  await browser.close();
  throw new Error("load-test lecture did not end before timeout");
}
await student.getByTestId("student-ended").waitFor({ timeout: 20000 });
await shot(student, "student-ended-mobile");

await student.goto(`${base}/materials/${lectureId}/review`);
await settle(student, 1600);
await shot(student, "replay");

await student.goto(`${base}/materials/${lectureId}/cards`);
await settle(student, 1600);
await shot(student, "gapcards");

await studentCtx.close();
await browser.close();
console.log("live screenshots in", out);
