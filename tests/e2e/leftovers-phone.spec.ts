import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { requiredDay1Default } from "./helpers/day1AccessDefaults";
import { asRegisteredAttendee } from "./helpers/persona";
import { grantSpecialGuestAccess, isDeployedBrowserRun } from "./helpers/roleJourney";

/**
 * The leftover screens on a narrow phone: each says what it should, nothing scrolls sideways, and
 * every control they add is at least 44 px high. A picture of each is kept (artifacts/leftovers-phone).
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey");

const WIDTHS = [320, 390];
const EVENT = "demo";
/** The id the venue links with: "demo" is an alias for this event. */
const VENUE_EVENT = "event-summit";

/** Look at one screen at both widths. `part` is the piece of the page this work added. */
async function onPhones(page: Page, name: string, part: string, ownControls = true) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 740 });
    const added = page.locator(part).first();
    await expect(added, `${name} at ${width}: the screen is there`).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, `${name} at ${width}: no sideways scroll`).toBeLessThanOrEqual(0);
    const short = await added.locator("a:visible, button:visible, input:not([type=hidden]):visible").evaluateAll((controls) =>
      controls.map((control) => ({ text: (control.textContent || control.getAttribute("name") || "").trim(), height: control.getBoundingClientRect().height })).filter((control) => control.height < 43.5));
    if (ownControls) expect(short, `${name} at ${width}: every control is at least 44 px`).toEqual([]);
    await page.screenshot({ path: `artifacts/leftovers-phone/${name}-${width}.png`, fullPage: true });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: `artifacts/leftovers-phone/${name}-${width}-dark.png`, fullPage: true });
    await page.emulateMedia({ colorScheme: "light" });
  }
}

async function ownerSignIn(page: Page) {
  await page.goto("/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await page.waitForURL(/\/app/, { timeout: 20_000 });
}

test("an emailed return link says what happened to it", async ({ page }) => {
  // Twenty full-page pictures: 20 to 25 s on a good runner, past the 30 s default on a slow one.
  test.setTimeout(90_000);
  for (const state of ["used", "expired", "unchecked", "bad", "open"]) {
    await gotoAndAssert(page, `/venue/${EVENT}/lobby?returnLink=${state}`);
    await onPhones(page, `return-link-${state}`, `[data-testid="return-link-${state}"]`);
  }
  // The button with no link held behind it restores nothing and says so.
  await page.getByTestId("return-link-confirm").click();
  await expect(page.getByTestId("return-link-bad")).toBeVisible();
  expect((await page.context().cookies()).some((cookie) => cookie.name === "wpl_attendee_session")).toBe(false);
});

test("a session page sends a question to Help", async ({ page }) => {
  await asRegisteredAttendee(page, VENUE_EVENT);
  await gotoAndAssert(page, `/venue/${VENUE_EVENT}/sessions`);
  const first = await page.locator(`a[href^="/venue/${VENUE_EVENT}/sessions/"]`).first().getAttribute("href");
  expect(first, "the event lists at least one session").toBeTruthy();
  await gotoAndAssert(page, first!);
  await onPhones(page, "session-questions", '[data-testid="session-questions"]');
  await page.getByTestId("session-questions").getByRole("link", { name: "Open Help" }).click();
  await expect(page).toHaveURL(new RegExp(`/venue/${VENUE_EVENT}/help`));
});

test("a sponsor sees their own leads and report screens", async ({ page }) => {
  await grantSpecialGuestAccess(page, "sponsor", EVENT);
  await gotoAndAssert(page, `/sponsor/events/${EVENT}`);
  const form = page.getByTestId("guest-identity-form");
  await expect(form).toBeVisible();
  await page.getByTestId("guest-name").fill("TEST Phone Sponsor");
  await page.getByTestId("guest-company").fill("TEST Co");
  await page.getByTestId("guest-identity-submit").click();
  // The name is saved by the form's own round trip; leaving before it lands drops it.
  // Saved, the same form stays under the booth editor with the name filled in.
  await expect(form).toHaveAttribute("data-has-identity", "true");
  await gotoAndAssert(page, `/sponsor/events/${EVENT}/leads`);
  await expect(page.getByRole("heading", { name: /opted in at your booth/ })).toBeVisible();
  await onPhones(page, "sponsor-leads", "main");
  await gotoAndAssert(page, `/sponsor/events/${EVENT}/report`);
  await expect(page.getByRole("heading", { name: /has not ended yet|Your numbers from this event/ })).toBeVisible();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "artifacts/leftovers-phone/sponsor-report-390.png", fullPage: true });
});

test("the page shown when setup is unfinished says so in plain words", async ({ page }) => {
  await page.goto("/production-access/setup-error");
  await onPhones(page, "setup-error", "main", false);
  const fold = page.locator("summary");
  expect((await fold.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(43.5);
  await expect(page.getByText("Production access is not configured yet.")).toBeHidden();
  await fold.click();
  await expect(page.getByText("Production access is not configured yet.")).toBeVisible();
  await onPhones(page, "setup-error-opened", "main", false);
});

test("the owner's screens: what Miles remembers, the stop switch, the cap, settings", async ({ page }) => {
  test.setTimeout(120_000);
  await ownerSignIn(page);
  await gotoAndAssert(page, "/app/owner/miles-memory");
  await onPhones(page, "miles-memory", '[data-testid="miles-memory"]');
  await gotoAndAssert(page, "/app/capacity");
  await onPhones(page, "capacity-stop-and-cap", '[data-testid="miles-ai-panel"]');
  await gotoAndAssert(page, "/app/settings");
  // Settings is an older screen this work did not add to: looked at for width, pictures kept.
  await onPhones(page, "settings", "main", false);
});
