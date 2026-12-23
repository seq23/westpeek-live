import { expect, test, type Page } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { isDeployedBrowserRun, loginAsOperator } from "./helpers/roleJourney";

/**
 * 22 Dec 2026 security review: /app/events/<id>/access scrolled sideways at 1321 px on a 390 px phone.
 * The page that hands out crew and guest links is the one a host opens on a phone before doors open.
 * Local file-store run only (the event is created here).
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; deployed proof is the owner's throwaway event");

async function createNowEvent(page: Page, name: string) {
  await loginAsOperator(page, "/app/events/new");
  await page.getByTestId("when-now").check();
  await page.locator('[name="name"]').fill(name);
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  return new URL(page.url()).pathname.split("/")[2];
}

/** The widest things sticking out past the phone, so a red run names the culprit. */
async function overflow(page: Page) {
  return page.evaluate(() => {
    const width = window.innerWidth;
    const offenders = Array.from(document.querySelectorAll("body *"))
      .filter((el) => {
        // Only what can widen the page: not inside a closed menu, not inside a box that clips or scrolls itself.
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
          if (up.tagName === "DETAILS" && !(up as HTMLDetailsElement).open && !(el.parentElement === up && el.tagName === "SUMMARY")) return false;
          const style = getComputedStyle(up);
          if (style.overflowX !== "visible") return false;
        }
        return true;
      })
      .map((el) => ({ el, right: Math.round(el.getBoundingClientRect().right) }))
      .filter((item) => item.right > width + 1)
      .sort((a, b) => b.right - a.right)
      .slice(0, 5)
      .map((item) => `${item.el.tagName.toLowerCase()}[${item.el.getAttribute("data-testid") || ""}].${String(item.el.getAttribute("class") || "").slice(0, 60)} right=${item.right}`);
    return { scrollWidth: document.documentElement.scrollWidth, width, offenders };
  });
}

for (const width of [390, 320]) {
  test(`the Access page does not scroll sideways at ${width} px, and every crew role has a link`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 800 });
    const eventId = await createNowEvent(page, `Phone access ${Date.now()}`);
    await page.setViewportSize({ width, height: 800 });
    await gotoAndAssert(page, `/app/events/${eventId}/access`);
    await expect(page.getByTestId("host-panel")).toBeVisible();
    // Every crew role the owner can hand out, except the plain crew code, which is not a role link.
    for (const role of ["executive_producer", "producer", "technical_director", "show_caller", "moderator", "va", "support"]) {
      await expect(page.getByTestId(`crew-role-link-${role}`), `a link for ${role}`).toHaveCount(1);
    }
    const measured = await overflow(page);
    expect(measured.scrollWidth, `sideways scroll at ${width}px: ${measured.offenders.join(" | ")}`).toBeLessThanOrEqual(width);
  });
}
