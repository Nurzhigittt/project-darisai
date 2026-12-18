import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const path of ["/", "/privacy", "/status", "/login"]) {
  test(`axe WCAG 2.2 AA: ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      results.violations,
      results.violations.map((violation) => violation.help).join("\n"),
    ).toEqual([]);
  });
}

// My materials as a table, with one open and one closed review, in both themes and on a phone.
for (const [theme, width] of [["light", 1280], ["dark", 390]] as const) {
  test(`axe WCAG 2.2 AA: /materials with lectures, ${theme} ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((value) => localStorage.setItem("daris.theme", value), theme);
    await page.goto("/materials", { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("daris-local-v1");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction("sessions", "readwrite");
      const day = 86_400_000;
      for (const [id, offset] of [["axe-open", day], ["axe-closed", -day]] as const) {
        tx.objectStore("sessions").put({
          lectureId: id, joinCode: "ABC123", signalToken: "test-only", replayToken: "test-only",
          lecture: { id, title: `Lecture ${id}`, course_title: "Physics", status: "ended", language: "en" },
          wsUrl: "", joinedAt: new Date(Date.now() - 2 * day).toISOString(),
          signalTokenExpiresAt: new Date().toISOString(), replayTokenExpiresAt: new Date(Date.now() + offset).toISOString(),
          nextSeq: 1, cooldownUntil: 0,
        });
      }
      await new Promise((resolve) => { tx.oncomplete = resolve; });
      db.close();
    });
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("rowheader")).toHaveCount(2);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations, results.violations.map((violation) => violation.help).join("\n")).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

// All cards: the deck with its filters, one card turned over, in both themes and on a phone.
for (const [theme, width] of [["light", 1280], ["dark", 390]] as const) {
  test(`axe WCAG 2.2 AA: /materials/cards with an open card, ${theme} ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((value) => { localStorage.setItem("daris.theme", value); localStorage.setItem("daris.locale", "en"); }, theme);
    await page.goto("/materials/cards", { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("daris-local-v1");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction(["sessions", "gapcards"], "readwrite");
      const id = "axe-cards";
      tx.objectStore("sessions").put({
        lectureId: id, joinCode: "ABC123", signalToken: "test-only", replayToken: "test-only",
        lecture: { id, title: "Mechanics", course_title: "Physics", status: "ended", language: "en" },
        wsUrl: "", joinedAt: new Date().toISOString(), signalTokenExpiresAt: new Date().toISOString(),
        replayTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(), nextSeq: 1, cooldownUntil: 0,
      });
      for (const [n, topic] of [[1, "Net force"], [2, "Friction"]] as const) {
        tx.objectStore("gapcards").put({ id: `${id}:${n}`, lectureId: id, front: `What does ${topic.toLowerCase()} change?`, quote: `A quote about ${topic.toLowerCase()}.`, offsetMs: n * 60_000, createdAt: new Date().toISOString(), conceptTitle: topic });
      }
      await new Promise((resolve) => { tx.oncomplete = resolve; });
      db.close();
    });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^Open card: What does net force change/ }).click();
    await page.getByRole("button", { name: "Flip the card" }).click();
    await expect(page.getByRole("button", { name: /^I know it, / })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations, results.violations.map((violation) => violation.help).join("\n")).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
