// Capture fresh README screenshots from the current app using synthetic seed data.
// Run from frontend/: node scripts/capture-readme-static.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const seed = JSON.parse(
  fs.readFileSync(path.join(root, "artifacts/seed/latest.json"), "utf8"),
);
const base = process.env.README_BASE_URL ?? "http://127.0.0.1:3000";
const invite = process.env.README_INVITE ?? "DARIS-TEACH-2026";
const out = process.env.README_SHOT_DIR ?? path.join(root, "brand/readme/raw");
fs.mkdirSync(out, { recursive: true });

const courseId = seed.course.id;
const groupId = seed.groups[0].lecture_id;
const live = seed.live_test;

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(700);
}

async function save(page, name, fullPage = false) {
  await settle(page);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: fullPage || ["summary","privacy","brief","cohort"].includes(name) });
  console.log("captured", name);
}

async function context(browser, options = {}, theme = "light") {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1.5,
    locale: "en-US",
    ...options,
  });
  await ctx.addInitScript(
    ({ theme }) => {
      localStorage.setItem("daris.locale", "ru");
      localStorage.setItem("daris.theme", theme);
    },
    { theme },
  );
  return ctx;
}

const browser = await chromium.launch();

// Public pages: landing light/dark and mobile.
{
  const ctx = await context(browser);
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await save(page, "landing-light");
  await ctx.close();
}
{
  const ctx = await context(browser, { colorScheme: "dark" }, "dark");
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await save(page, "landing-dark");
  await ctx.close();
}
{
  const ctx = await context(
    browser,
    { viewport: { width: 390, height: 960 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  );
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await save(page, "landing-mobile");
  await page.goto(base + `/join/${live.join_code}`);
  await save(page, "join-mobile");
  await ctx.close();
}

// Professor workspace: real invite login, then seeded synthetic course pages.
{
  const ctx = await context(browser, { viewport: { width: 1440, height: 1160 } });
  const page = await ctx.newPage();
  await page.goto(base + "/login");
  await page.getByLabel("Инвайт-код").fill(invite);
  await page.getByRole("button", { name: "Продолжить" }).click();
  await page.waitForURL(/\/lectures$/, { timeout: 20000 });
  await save(page, "professor-home");

  await page.goto(`${base}/courses/${courseId}`);
  await save(page, "course");

  await page.goto(`${base}/lectures/${groupId}/results`);
  await save(page, "summary");

  await page.goto(`${base}/lectures/${groupId}/recommendations`);
  await save(page, "brief");

  await page.goto(`${base}/courses/${courseId}/memory`);
  await save(page, "cohort");

  await page.goto(`${base}/settings/autonomy/${groupId}`);
  await save(page, "autonomy");

  await page.goto(`${base}/privacy`);
  await save(page, "privacy");

  await ctx.close();
}

await browser.close();
console.log("raw screenshots in", out);
