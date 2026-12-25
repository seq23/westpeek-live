import { expect, test } from "../fixtures";
import { requiredDay1Default } from "../helpers/day1AccessDefaults";

// Temporary evidence, never merged: the next page is slow to arrive, so a 5 s poll falls due while it loads.
test("a poll that falls due while the next page is loading", async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await page.waitForURL(/\/app/);
  const tries: string[] = [];
  for (let round = 1; round <= 3; round++) {
    const first = page.waitForResponse(/\/api\/show\/timer/);
    await page.goto("/app/events/event-summit/run-of-show");
    await first;
    errors.length = 0;
    let started = 0;
    const count = (request: { url: () => string }) => { if (request.url().includes("/api/show/timer")) started++; };
    await page.route(/\/app\/events\/event-summit\/tasks/, async (route) => {
      if (route.request().isNavigationRequest()) await new Promise((resolve) => setTimeout(resolve, 7_000));
      await route.continue();
    });
    page.on("request", count);
    await page.goto("/app/events/event-summit/tasks");
    await page.waitForTimeout(1_500);
    page.off("request", count);
    await page.unroute(/\/app\/events\/event-summit\/tasks/);
    tries.push(`round ${round}: timer reads started while leaving=${started} pageerrors=${JSON.stringify(errors.filter((e) => e.includes("/api/show/timer")))}`);
  }
  console.log(`TIMER_EVIDENCE\n${tries.join("\n")}`);
  expect(tries.filter((line) => !line.endsWith("pageerrors=[]"))).toEqual([]);
});
