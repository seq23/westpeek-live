import { expect, test } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { grantCrewAccess, isDeployedBrowserRun, loginAsOperator } from "./helpers/roleJourney";

/**
 * Leaving a page with the show clock on it. WebKit reports a poll the page change cuts off as a page
 * error, so the clock stops its own request as the page is left, says nothing about a lost
 * connection, and reads again when the page comes back. Every clock read is held open here so there
 * is always one in flight to stop.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey");

test("leaving the page stops the clock's own read, without calling it a lost connection", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAsOperator(page, "/app/events/new");
  await page.getByTestId("when-now").check();
  await page.locator('[name="name"]').fill(`Poll Leaving ${Date.now()}`);
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  const eventId = new URL(page.url()).pathname.split("/")[2];

  await page.addInitScript(() => {
    const real = window.fetch.bind(window);
    const reads: (AbortSignal | null)[] = [];
    Object.assign(window, { clockReads: reads });
    window.fetch = (input, init) => {
      if (!String(input).includes("/api/show/timer")) return real(input, init);
      const signal = init?.signal ?? null;
      reads.push(signal);
      return new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError"))));
    };
  });
  await grantCrewAccess(page, "show_caller", eventId);
  await gotoAndAssert(page, `/crew/events/${eventId}/run-of-show`);
  await expect(page.getByTestId("show-clock")).toBeVisible();

  const reads = () => page.evaluate(() => (window as unknown as { clockReads: (AbortSignal | null)[] }).clockReads.map((s) => (s ? s.aborted : "cannot be stopped")));
  await expect.poll(async () => (await reads()).length).toBeGreaterThan(0);

  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  const atLeave = await reads();
  expect(atLeave.every((state) => state === true)).toBe(true);
  await page.waitForTimeout(6_000); // longer than one poll interval
  expect((await reads()).length).toBe(atLeave.length);
  await expect(page.getByTestId("show-clock-reconnecting")).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect.poll(async () => (await reads()).length).toBeGreaterThan(atLeave.length);
});
