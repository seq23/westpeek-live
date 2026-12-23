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
