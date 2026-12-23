import { expect, test, type Page } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { grantCrewAccess, grantSpecialGuestAccess, isDeployedBrowserRun, loginAsOperator } from "./helpers/roleJourney";

/**
 * The show clock, end to end on a fresh runtime event (so the desktop and the phone project never
 * share a clock): the crew starts it, a speaker's green room and the client's now/next follow it
 * without anyone texting them, the advance is guarded (the first press only arms), and a dropped
 * network never stops the count. Runs in the desktop and the Pixel 5 project; the widths test
 * also checks 390 px and 320 px for sideways scroll.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; the show clock's deployed proof is the owner's throwaway event");

async function createNowEvent(page: Page, name: string) {
  await loginAsOperator(page, "/app/events/new");
  await page.getByTestId("when-now").check();
  await page.locator('[name="name"]').fill(name);
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  return new URL(page.url()).pathname.split("/")[2];
}

async function crewOnClock(page: Page, eventId: string) {
  await grantCrewAccess(page, "show_caller", eventId);
  await gotoAndAssert(page, `/crew/events/${eventId}/run-of-show`);
  const clock = page.getByTestId("show-clock");
  await expect(clock).toBeVisible();
  return clock;
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("crew starts the clock, the advance is guarded, a speaker and a client follow, and the count survives a dropped network", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const eventId = await createNowEvent(page, `Show Clock ${Date.now()}`);

  const crewContext = await browser.newContext();
  const crew = await crewContext.newPage();
  const clock = await crewOnClock(crew, eventId);
  await expect(clock).toHaveAttribute("data-status", "idle");
  await expect(crew.getByTestId("show-clock-segment")).toHaveText("Not started");

  // Start. The crew sees a running countdown and a cue.
  await crew.getByTestId("show-clock-start").click();
  await expect(clock).toHaveAttribute("data-status", "running");
  await expect(crew.getByTestId("show-clock-countdown")).toHaveText(/^-?\d+:\d{2}$/);
  await expect(crew.getByTestId("show-clock-cue")).toBeVisible();
  const title = (await crew.getByTestId("show-clock-segment").textContent()) || "";
  expect(title.length).toBeGreaterThan(0);

  // A speaker, in their own browser, sees the same countdown without anyone telling them.
  const speakerContext = await browser.newContext();
  const speaker = await speakerContext.newPage();
  await grantSpecialGuestAccess(speaker, "speaker", eventId);
  await gotoAndAssert(speaker, `/speaker/events/${eventId}`);
  await speaker.getByTestId("guest-name").fill("Ada Lovelace");
  await speaker.getByTestId("guest-identity-submit").click();
  await expect(speaker.getByTestId("speaker-portal-shell")).toContainText("Ada Lovelace");
  await gotoAndAssert(speaker, `/speaker/events/${eventId}/green-room`);
  await expect(speaker.getByTestId("show-clock")).toHaveAttribute("data-status", "running", { timeout: 15_000 });
  await expect(speaker.getByTestId("show-clock-countdown")).toHaveText(/^-?\d+:\d{2}$/);
  await expect(speaker.getByTestId("show-clock-controls")).toHaveCount(0); // a speaker watches, never presses

  // A client, in theirs, sees what is on now.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  await grantSpecialGuestAccess(client, "client", eventId);
  await gotoAndAssert(client, `/client/west-peek/events/${eventId}`);
  await expect(client.getByTestId("show-now-next")).toBeVisible();
  await expect(client.getByTestId("show-now")).toContainText(title.trim());
  await expect(client.getByTestId("show-now-left")).toContainText(/left|over/);

  // Pause stops the number; resume starts it again.
  await crew.getByTestId("show-clock-pause").click();
  await expect(clock).toHaveAttribute("data-status", "paused");
  const frozen = await crew.getByTestId("show-clock-countdown").textContent();
  await crew.waitForTimeout(2_500);
  await expect(crew.getByTestId("show-clock-countdown")).toHaveText(frozen || "");
  await crew.getByTestId("show-clock-resume").click();
  await expect(clock).toHaveAttribute("data-status", "running");

  // A dropped network: the number keeps counting and one small line says reconnecting.
  await crewContext.setOffline(true);
  await expect(crew.getByTestId("show-clock-reconnecting")).toBeVisible({ timeout: 20_000 });
  const before = await crew.getByTestId("show-clock-countdown").textContent();
  await crew.waitForTimeout(3_000);
  const during = await crew.getByTestId("show-clock-countdown").textContent();
  expect(during).not.toBe(before);
  await expect(crew.getByTestId("show-clock-reconnecting")).toBeVisible();
  await crewContext.setOffline(false);
  await expect(crew.getByTestId("show-clock-reconnecting")).toHaveCount(0, { timeout: 20_000 });

  // The advance is guarded: the first press only arms it, and the arm lapses by itself.
  await crew.getByTestId("show-clock-advance").click();
  await expect(crew.getByTestId("show-clock-armed")).toBeVisible();
  await expect(clock).toHaveAttribute("data-status", "running");
  await expect(crew.getByTestId("show-clock-advance-confirm")).toBeHidden({ timeout: 10_000 });
  await expect(clock).toHaveAttribute("data-status", "running");
  await expect(crew.getByTestId("show-clock-segment")).toHaveText(title);

  // Arm again and confirm: the show moves on (to the next segment, or ends on the last one).
  await crew.getByTestId("show-clock-advance").click();
  await crew.getByTestId("show-clock-advance-confirm").click();
  await expect.poll(async () => {
    const status = await clock.getAttribute("data-status");
    const now = await crew.getByTestId("show-clock-segment").textContent();
    return status === "ended" || now !== title;
  }, { timeout: 15_000 }).toBe(true);

  // The after-show log: crew only. The crew page lists every press with its time, role and action;
  // the speaker's and the client's pages never carry it.
  await crew.reload();
  await expect(crew.getByTestId("show-log")).toBeVisible();
  await expect(crew.getByTestId("show-log-entry")).toHaveCount(4); // start, pause, resume, advance
  const logText = (await crew.getByTestId("show-log-entries").textContent()) || "";
  expect(logText).toMatch(/Started the clock/);
  expect(logText).toMatch(/Paused/);
  expect(logText).toMatch(/Resumed/);
  expect(logText).toMatch(/Moved on/);
  expect(logText).toMatch(/show_caller/);
  expect(logText).toMatch(/\d{1,2}:\d{2}:\d{2}/); // a time to the second
  await expect(crew.getByTestId("show-log-overrun-none")).toBeVisible(); // a few seconds on a 60-minute slot: nothing ran over
  await expect(speaker.getByTestId("show-log")).toHaveCount(0);
  await expect(client.getByTestId("show-log")).toHaveCount(0);
  await noSidewaysScroll(crew);

  // A special guest who can look at the crew page but not press the clock gets no log either.
  const liteContext = await browser.newContext();
  const lite = await liteContext.newPage();
  await grantSpecialGuestAccess(lite, "crew_lite", eventId);
  await gotoAndAssert(lite, `/crew/events/${eventId}/run-of-show`);
  await expect(lite.getByTestId("show-clock")).toBeVisible();
  await expect(lite.getByTestId("show-log")).toHaveCount(0);
  await liteContext.close();

  await expect(crew.locator("body")).not.toContainText(/Application error|Internal Server Error/i);
  await crewContext.close();
  await speakerContext.close();
  await clientContext.close();
});

test("an attendee or anyone signed out never gets the clock from the API", async ({ page }) => {
  const response = await page.request.get("/api/show/timer?eventId=demo");
  expect(response.status()).toBe(403);
  expect((await page.request.get("/api/show/timer")).status()).toBe(400);
});

test("the crew clock fits a phone: no sideways scroll at 390 and 320 px, and every button is a real tap target", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const eventId = await createNowEvent(page, `Show Clock Phone ${Date.now()}`);
  const context = await browser.newContext();
  const crew = await context.newPage();
  const clock = await crewOnClock(crew, eventId);
  await crew.getByTestId("show-clock-start").click();
  await expect(clock).toHaveAttribute("data-status", "running");
  for (const width of [390, 375, 320]) {
    await crew.setViewportSize({ width, height: 844 });
    await expect(crew.getByTestId("show-clock-countdown")).toBeVisible();
    await noSidewaysScroll(crew);
    const box = await crew.getByTestId("show-clock-advance").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect((box?.x ?? -1)).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  await context.close();
});

async function createThreePartEvent(page: Page, name: string) {
  await loginAsOperator(page, "/app/templates");
  const templateName = `Three part ${Date.now()}`;
  await page.getByTestId("template-name").fill(templateName);
  await page.getByTestId("template-description").fill("Welcome, talk, questions.");
  await page.getByTestId("template-duration").fill("60");
  await page.getByTestId("template-sessions").fill("Welcome | 10\nMain talk | 35\nQ&A | 15");
  await page.getByTestId("save-template-submit").click();
  await expect(page.getByTestId("template-saved")).toContainText(templateName);
  const card = page.locator('[data-testid^="template-template-"]').first();
  const templateId = (await card.getAttribute("data-testid"))!.replace(/^template-/, "");
  await page.getByTestId(`use-template-${templateId}`).click();
  await expect(page).toHaveURL(/\/app\/events\/new\?template=/);
  await page.getByTestId("create-event-name").fill(name);
  await page.getByTestId("when-now").check();
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  return new URL(page.url()).pathname.split("/")[2];
}

/**
 * Stops the page's own clock, so an armed Next cannot lapse and the 5 s poll cannot fire however slow
 * the runner is. Needs `page.clock.install()` before the first load. The jump fires the poll that was
 * due once; waiting for its answer means no late copy of the clock can land in the middle of the test.
 */
async function freezeClock(page: Page) {
  const now = await page.evaluate(() => Date.now());
  const lastPoll = page.waitForResponse((response) => response.url().includes("/api/show/timer"));
  await page.clock.pauseAt(now + 60_000);
  await lastPoll;
}

test("two crew phones: one armed Next, the other moved the show, and the first confirm cannot skip a segment", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const eventId = await createThreePartEvent(page, `Two Phones ${Date.now()}`);

  const contextA = await browser.newContext();
  const phoneA = await contextA.newPage();
  await phoneA.clock.install();
  const clockA = await crewOnClock(phoneA, eventId);
  const contextB = await browser.newContext();
  const phoneB = await contextB.newPage();
  const clockB = await crewOnClock(phoneB, eventId);

  await phoneA.getByTestId("show-clock-start").click();
  await expect(clockA).toHaveAttribute("data-status", "running");
  await expect(phoneA.getByTestId("show-clock-segment")).toHaveText("Welcome");
  await phoneB.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(clockB).toHaveAttribute("data-status", "running");
  await expect(phoneB.getByTestId("show-clock-segment")).toHaveText("Welcome");

  // Phone A arms Next on Welcome with its clock stopped; phone B moves the show to Main talk.
  await freezeClock(phoneA);
  await phoneA.getByTestId("show-clock-advance").click();
  await expect(phoneA.getByTestId("show-clock-advance-confirm")).toBeVisible();
  await phoneB.getByTestId("show-clock-advance").click();
  await phoneB.getByTestId("show-clock-advance-confirm").click();
  await expect(phoneB.getByTestId("show-clock-segment")).toHaveText("Main talk");

  // Phone A's next look at the clock shows Main talk. Its armed Next is void: no confirm left to press.
  await expect(phoneA.getByTestId("show-clock-advance-confirm")).toBeVisible();
  await phoneA.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(phoneA.getByTestId("show-clock-segment")).toHaveText("Main talk");
  await expect(phoneA.getByTestId("show-clock-advance-confirm")).toHaveCount(0);
  await expect(phoneA.getByTestId("show-clock-message")).toContainText("The show moved on while you were about to press");

  // Again, but this time phone A confirms before it has looked: the server itself refuses the press.
  await phoneA.getByTestId("show-clock-advance").click();
  await phoneB.getByTestId("show-clock-advance").click();
  await phoneB.getByTestId("show-clock-advance-confirm").click();
  await expect(phoneB.getByTestId("show-clock-segment")).toHaveText("Q&A");
  await expect(phoneA.getByTestId("show-clock-segment")).toHaveText("Main talk");
  await phoneA.getByTestId("show-clock-advance-confirm").click();
  await expect(phoneA.getByTestId("show-clock-message")).toContainText("The show has moved on. Refresh and look again.");
  await expect(phoneA.getByTestId("show-clock-segment")).toHaveText("Q&A");

  // Nobody was skipped: the show is still on Q&A, and the log has phone B's two advances and nothing of phone A's.
  await phoneB.reload();
  await expect(phoneB.getByTestId("show-clock-segment")).toHaveText("Q&A");
  await expect(phoneB.getByTestId("show-log-entry").filter({ hasText: "Moved on" })).toHaveCount(2);
  await expect(phoneB.getByTestId("show-log-entry")).toHaveCount(3); // start, two advances

  await contextA.close();
  await contextB.close();
});
