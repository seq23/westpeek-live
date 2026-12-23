import { expect, test } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { loginAsOperator } from "./helpers/roleJourney";

/**
 * Found in the 22 Dec 2026 click-through of every page: a placeholder on a public page, two gate
 * hints that named server settings, and an overview that scrolled sideways on a laptop.
 */
test("the invitation page speaks to a real invitee, not a build note", async ({ page }) => {
  await gotoAndAssert(page, "/accept-invite");
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(text).toContain("Open your invitation");
  expect(text).not.toMatch(/Batch 3A|Resend|not wired|shell/i);
});

for (const gate of ["operator", "crew"] as const) {
  test(`the ${gate} gate never names a server setting`, async ({ page }) => {
    await gotoAndAssert(page, `/production-access/${gate}`);
    const html = await page.content();
    expect(html).not.toMatch(/OPERATOR_LAUNCHPAD_PASSWORD|CREW_ACCESS_PASSWORD|_PASSWORD/);
  });
}

test("the event overview does not scroll sideways on a 1280 px laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAsOperator(page, "/app/events/event-summit/overview");
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
});
