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
const courses = await (await fetch(api + "/api/v1/courses", {headers:authHeaders})).json();
const course = courses.find(item => item.title === "Механика жидкости") ??
  await create("courses", {title: "Механика жидкости"});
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
  deviceScaleFactor: 1.5,
  locale: "en-US",
});
await studentCtx.addInitScript(() => {
  localStorage.setItem("daris.locale", "ru");
  localStorage.setItem("daris.theme", "light");
});
const student = await studentCtx.newPage();

const current = await (
  await fetch(`${api}/api/v1/lectures/${lectureId}`, { headers: authHeaders })
).json();
if (current.status === "scheduled") await control("start");
else if (current.status === "ended") throw new Error("post-capture lecture is already ended; reseed first");

await student.goto(`${base}/join/${joinCode}`);
await student.getByRole("button", { name: "Войти на лекцию" }).click();
await student.waitForURL(new RegExp(`/s/${lectureId}$`), { timeout: 55000 });
await student.waitForFunction(
  () => document.querySelector('[data-testid="signal-button"]')?.getAttribute("data-state") === "ready",
  null,
  { timeout: 55000 },
);
await student.getByTestId("signal-button").click();
await student.getByText("Сигнал получен").first().waitFor({ timeout: 55000 });
await settle(student, 1200);
await control("end");
await student.getByTestId("student-ended").waitFor({ timeout: 55000 });

await student.goto(`${base}/materials/${lectureId}/review`);
await student.getByRole("button", { name: "Начать разбор" }).waitFor({ timeout: 55000 });
await student.getByRole("button", { name: "Начать разбор" }).click();
await student.getByRole("heading", { name: "Ваши моменты для разбора" }).waitFor({ timeout: 55000 });
await settle(student, 1200);
await student.screenshot({path:path.join(out,"replay-evidence.png"), fullPage:true});
await student.getByRole("button", { name: /Открыть момент/ }).first().click();
await student.getByRole("button", { name: "Начать обсуждение" }).waitFor({ timeout: 15000 });
const reply = student.waitForResponse(r => r.url().endsWith("/replay/turn") && r.request().method() === "POST", {timeout: 55000});
await student.getByRole("button", { name: "Начать обсуждение" }).click();
const {turn} = await (await reply).json();
console.log("Turn", turn.source, turn.kind, turn.validation?.grounded_score, turn.citations.length);
if (process.env.README_REQUIRE_LIVE && (turn.source !== "live" || !turn.validation.citations_ok ||
    turn.validation.grounded_score < 0.8 || turn.validation.answer_leak || !turn.citations.length)) {
  throw new Error("Expected a validated live response");
}
await student.waitForFunction(
  () => !document.body.innerText.includes("Начать обсуждение"),
  null,
  { timeout: 55000 },
);
await settle(student, 1200);
await student.evaluate(() => window.scrollTo(0, 0));
await student.locator("summary:visible").filter({hasText:/Цитаты из лекции/}).last().click();
await student.locator("details[open] blockquote:visible").first().waitFor();
await settle(student);
await student.getByRole("heading",{name:"Фрагмент лекции",exact:true}).first().evaluate(el => window.scrollTo(0,scrollY+el.getBoundingClientRect().top-160));
await shot(student, "replay-dialogue");
await student.screenshot({path:path.join(out,"discussion.png"),fullPage:true});

await student.goto(`${base}/materials/${lectureId}/cards`);
await student.getByRole("button", { name: "Создать карточки" }).waitFor({ timeout: 55000 });
await student.getByRole("button", { name: "Создать карточки" }).click();
await student.getByRole("button", { name: "Знаю" }).first().waitFor({ timeout: 55000 });
await settle(student, 1200);
await student.evaluate(() => window.scrollTo(0, 0));
await student.screenshot({path:path.join(out,"gapcards-evidence.png"),fullPage:true});

await studentCtx.close();
await browser.close();
console.log("post-lecture screenshots in", out);
