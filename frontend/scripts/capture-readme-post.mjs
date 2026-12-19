// Capture Replay and GapCards from a real live student session on a transcript-backed lecture.
// Creates a synthetic lecture, joins as a student, signals, ends it, then opens Replay.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const base = process.env.README_BASE_URL ?? "http://127.0.0.1:3000";
const api = process.env.README_API_URL ?? "http://127.0.0.1:8000";
const invite = process.env.README_INVITE ?? "DARIS-TEACH-2026";

const out = process.env.README_SHOT_DIR ?? path.join(root, "brand/readme/raw");
fs.mkdirSync(out, { recursive: true });

if (!["localhost", "127.0.0.1"].includes(new URL(api).hostname)) throw new Error("Use a local synthetic database");
const login = await fetch(api + "/api/v1/auth/professor", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ invite_code: invite }),
});
const { access_token: token } = await login.json();
const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
async function create(route, body) {
  const response = await fetch(api + "/api/v1/" + route, {
    method: "POST", headers: authHeaders, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(route + " " + response.status);
  return response.json();
}
const course = await create("courses", {title: "Fluid mechanics " + Date.now()});
const lecture = await create("lectures", {course_id: course.id, title: "Давление и скорость потока", language: "ru"});
const lectureId = lecture.lecture_id;
const joinCode = lecture.join_code;
const {segments} = JSON.parse(fs.readFileSync(path.join(root, "backend/app/demo/scenarios/bernoulli_ru.json"), "utf8"));
await create("lectures/" + lectureId + "/transcript/import", {language: "ru", synthetic: true, segments});
const control = async (action) => {
  const response = await fetch(`${api}/api/v1/lectures/${lectureId}/control`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ action }),
  });
  if (!response.ok) throw new Error(`control ${action}: ${response.status} ${await response.text()}`);
};

async function settle(page, ms = 1000) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(ms);
}

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log("captured", name);
}

const browser = await chromium.launch();
const studentCtx = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  locale: "en-US",
});
await studentCtx.addInitScript(() => {
  localStorage.setItem("daris.locale", "en");
  localStorage.setItem("daris.theme", "light");
});
const student = await studentCtx.newPage();

const current = await (
  await fetch(`${api}/api/v1/lectures/${lectureId}`, { headers: authHeaders })
).json();
if (current.status === "scheduled") await control("start");
else if (current.status === "ended") throw new Error("post-capture lecture is already ended; reseed first");

await student.goto(`${base}/join/${joinCode}`);
await student.getByRole("button", { name: "Join lecture" }).click();
await student.waitForURL(new RegExp(`/s/${lectureId}$`), { timeout: 20000 });
await student.waitForFunction(
  () => document.querySelector('[data-testid="signal-button"]')?.getAttribute("data-state") === "ready",
  null,
  { timeout: 20000 },
);
await student.getByTestId("signal-button").click();
await student.getByText("Signal received").first().waitFor({ timeout: 20000 });
await settle(student, 1200);
await control("end");
await student.getByTestId("student-ended").waitFor({ timeout: 20000 });

await student.goto(`${base}/replay/${lectureId}`);
await student.getByRole("button", { name: "Start review" }).waitFor({ timeout: 20000 });
await student.getByRole("button", { name: "Start review" }).click();
await student.getByRole("heading", { name: "Your review moments" }).waitFor({ timeout: 20000 });
await settle(student, 1200);
await shot(student, "replay-evidence");
await student.getByRole("button", { name: /Open moment at/ }).first().click();
await student.getByRole("button", { name: "Begin discussion" }).waitFor({ timeout: 15000 });
await student.getByRole("button", { name: "Begin discussion" }).click();
await student.waitForFunction(
  () => !document.body.innerText.includes("Begin discussion"),
  null,
  { timeout: 20000 },
);
await settle(student, 1200);
await student.evaluate(() => window.scrollTo(0, 0));
await student.evaluate(() => window.scrollTo(0, 920));
await shot(student, "replay-dialogue");
await student.screenshot({path:path.join(out,"discussion.png"),fullPage:true});

await student.goto(`${base}/materials/${lectureId}`);
await student.getByRole("button", { name: "Create cards" }).waitFor({ timeout: 20000 });
await student.getByRole("button", { name: "Create cards" }).click();
await student.getByRole("button", { name: "I know it" }).waitFor({ timeout: 20000 });
await settle(student, 1200);
await student.evaluate(() => window.scrollTo(0, 0));
await student.screenshot({path:path.join(out,"gapcards-evidence.png"),fullPage:true});

await studentCtx.close();
await browser.close();
console.log("post-lecture screenshots in", out);
