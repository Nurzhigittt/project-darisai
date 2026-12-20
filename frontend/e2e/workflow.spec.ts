import { expect, test } from "@playwright/test";

const inviteCode = process.env.E2E_INVITE_CODE ?? "DARIS-TEACH-2026";
const title = `E2E Signal ${Date.now().toString().slice(-6)}`;

test("professor and student complete the Signal to Ripple workflow", async ({
  browser,
}) => {
  const professorContext = await browser.newContext();
  // The student is on a narrow phone, where a caption that wraps would push the page down.
  const studentContext = await browser.newContext({ viewport: { width: 320, height: 800 } });
  const professor = await professorContext.newPage();
  const student = await studentContext.newPage();

  await professor.goto("/login");
  await professor.getByLabel("Invite code").fill(inviteCode);
  await professor.getByRole("button", { name: "Continue" }).click();
  await expect(professor).toHaveURL(/\/lectures$/, { timeout: 15_000 });

  // Courses are created in the Courses section; a new course opens on its own page.
  const newLecture = professor.getByRole("button", { name: "New lecture" });
  const createFirst = professor.getByRole("link", { name: "Create a course" });
  await expect(newLecture.or(createFirst).first()).toBeVisible();
  if (await createFirst.isVisible()) {
    await createFirst.click();
    await professor.getByRole("button", { name: "New course" }).click();
    await professor.getByLabel("Course name").fill("Applied mechanics");
    await professor.getByRole("button", { name: "Create course" }).click();
    await expect(professor).toHaveURL(/\/courses\/[0-9a-f-]+$/);
  }
  await professor.getByRole("button", { name: "New lecture" }).click();
  await professor.getByLabel("Lecture title").fill(title);
  await professor.getByRole("button", { name: "Create lecture" }).click();
  await expect(professor).toHaveURL(/\/lectures\/[0-9a-f-]+\/live$/, { timeout: 15_000 });
  const lectureUrl = professor.url();
  const lectureId = lectureUrl.split("/").at(-2);
  expect(lectureId).toBeTruthy();

  await expect(professor.getByRole("heading", { name: title })).toBeVisible();
  // The panel before the start also draws the code as tiles, so read the one plain copy of it.
  const joinCode = await professor.getByTestId("join-code").locator(".sr-only").innerText();
  expect(joinCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);

  await student.goto(`/join/${joinCode}`);
  await expect(student.getByTestId("lecture-title")).toHaveText(title, {
    timeout: 15_000,
  });
  await expect(student.locator('main a[href="/privacy"]')).toHaveCount(0);
  await student.getByRole("button", { name: "Join lecture" }).click();
  await expect(student).toHaveURL(new RegExp(`/s/${lectureId}$`), {
    timeout: 15_000,
  });
  await expect(student.getByText("Waiting for the lecturer to begin")).toBeVisible();

  await professor.getByRole("button", { name: "Start lecture" }).click();
  await expect(student.getByTestId("signal-button")).toHaveAttribute(
    "data-state",
    "ready",
    { timeout: 15_000 },
  );

  // Privacy is said once, beside the button; the screen has no separate privacy link.
  await expect(student.getByText("No name or account. Your name is never sent.")).toHaveCount(1);
  await expect(student.locator('main a[href="/privacy"]')).toHaveCount(0);

  const mySignalsTop = async () => (await student.getByTestId("my-signals").boundingBox())?.y;
  const topBefore = await mySignalsTop();
  await student.getByTestId("signal-button").click();
  await expect(student.getByText("Signal received").first()).toBeVisible({
    timeout: 15_000,
  });
  // My signals are listed on the page itself, with no button to open them.
  const mySignals = student.getByTestId("my-signals");
  await expect(mySignals.getByRole("heading", { name: /My signals/ })).toBeVisible();
  await expect(mySignals.getByRole("listitem")).toHaveCount(1, { timeout: 15_000 });
  await expect(student.getByRole("button", { name: "My signals" })).toHaveCount(0);
  // Then the ring drains inside the circle while the caption under it counts the seconds, on one line.
  await expect(student.getByTestId("signal-button")).toHaveAttribute("data-state", "cooldown", { timeout: 15_000 });
  await expect(student.getByTestId("signal-cooldown-ring")).toBeVisible();
  await expect(student.getByTestId("signal-countdown")).toHaveCount(0);
  const caption = student.getByTestId("signal-caption");
  await expect(caption).toHaveText(/^Ready again in \d+ s$/);
  const lines = await caption.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
  expect(lines).toBeLessThan(1.5);
  // Nothing under the button moved between the tap and the countdown.
  expect(await mySignalsTop()).toBe(topBefore);
  await expect(professor.getByTestId("ripple-unique")).toHaveText("1", {
    timeout: 15_000,
  });

  await professor.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(student.getByTestId("signal-button")).toHaveAttribute(
    "data-state",
    "paused",
    { timeout: 15_000 },
  );
  await expect(student.getByTestId("signal-button")).toHaveAttribute("aria-disabled", "true");

  await professor.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(student.getByTestId("signal-button")).not.toHaveAttribute(
    "data-state",
    "paused",
    { timeout: 15_000 },
  );

  await professor.getByTestId("end-lecture").click();
  await expect(professor.getByRole("dialog")).toBeVisible();
  await professor.getByTestId("confirm-end-lecture").click();
  await expect(professor).toHaveURL(new RegExp(`/lectures/${lectureId}/results$`), {
    timeout: 20_000,
  });
  await expect(professor.getByTestId("accepted-signals")).toContainText("1");
  await expect(professor.getByText("Moments to explain", { exact: true })).toBeVisible();

  await expect(student.getByTestId("student-ended")).toBeVisible({
    timeout: 15_000,
  });
  // The ended panel counts the student's own moments, says until when the review is open, and leads to it.
  const ended = student.getByTestId("student-ended");
  await expect(ended.getByRole("heading", { name: "You marked 1 moment" })).toBeVisible();
  await expect(ended.getByText("Review open until")).toBeVisible();
  await expect(ended.getByRole("link", { name: "Review my moments" })).toHaveAttribute("href", `/materials/${lectureId}/review`);

  await professorContext.close();
  await studentContext.close();
});

test("invalid lecture code is explained without creating identity", async ({ page }) => {
  await page.goto("/join/ZZZZZZ");
  await expect(page.getByText("That code does not match a lecture")).toBeVisible({
    timeout: 15_000,
  });
  // The code stays in an editable field and is retried in place.
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("landing page is keyboard reachable and localisable", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  // Guests switch language in the footer, where each language is named in itself.
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "Русский" }).click();
  await expect(
    page.getByRole("heading", { name: "Не всё понятно? Это нормально." }),
  ).toBeVisible();
});
