import { expect, test, type Page } from "./fixtures";
import { TICK_HEADER, TICK_PATH, tickPass } from "../../services/miles/tickAuth";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { day1Default, requiredDay1Default } from "./helpers/day1AccessDefaults";
import { DEFAULT_E2E_SECRET, isDeployedBrowserRun, loginAsOperator } from "./helpers/roleJourney";

/**
 * Miles's emails as the two people who run them live it: a partner reading the exact words and saying
 * yes or taking it back, and the operator on shift who can stop but not approve. Then one event's
 * switch, and the five-minute check the Worker makes. No email can leave: this server has no mail key.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; it would change real approvals on a deployed site");
test.use({ actionTimeout: 15_000 });

const TEMPLATES = ["speaker_tech_check", "speaker_call", "sponsor_package", "attendee_start", "morning_report"];

async function loginOwner(page: Page) {
  await gotoAndAssert(page, "/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await expect(page).toHaveURL(/\/app/);
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test("a partner reads each wording, approves one, takes it back; every one starts as a draft", async ({ page }) => {
  await loginOwner(page);
  await gotoAndAssert(page, "/app/settings");
  for (const id of TEMPLATES) {
    await expect(page.getByTestId(`miles-template-state-${id}`)).toHaveText("Draft. Waiting for Scooter's yes.");
    await expect(page.getByTestId(`miles-template-${id}`)).toContainText("I'm an AI assistant, not a person.");
    await expect(page.getByTestId(`miles-template-${id}`)).toContainText("can't agree to prices, packages, schedule changes or any terms");
  }
  await noSidewaysScroll(page);

  // The test copy has one possible destination; with no address on the team list it goes nowhere.
  await page.getByTestId("miles-test-speaker_call-button").click();
  await expect(page.getByTestId("miles-test-speaker_call-result")).toContainText("nowhere to send the test");

  await page.getByTestId("miles-approve-speaker_call-button").click();
  await expect(page.getByTestId("miles-template-state-speaker_call")).toContainText("Approved by Owner");
  await expect(page.getByTestId("miles-template-attendee_start")).toHaveAttribute("data-approved", "false");
  await page.getByTestId("miles-approve-speaker_call-button").click();
  await expect(page.getByTestId("miles-template-speaker_call")).toHaveAttribute("data-approved", "false");
});

test("one event's reminders: off until switched on, the check runs, and only the Worker can call it", async ({ page, request, browser }) => {
  await loginOwner(page);
  await gotoAndAssert(page, "/app/events/new");
  await page.getByTestId("when-now").check();
  await page.getByLabel(/^Event name/i).fill(`Reminder Room ${Date.now()}`);
  await page.getByLabel(/^Format/i).selectOption("room");
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  const eventId = new URL(page.url()).pathname.split("/")[2];

  expect((await request.post(TICK_PATH)).status()).toBe(404);
  const pass = await tickPass(process.env.V5_ACCESS_COOKIE_SECRET || day1Default("V5_ACCESS_COOKIE_SECRET", DEFAULT_E2E_SECRET));
  const check = await request.post(TICK_PATH, { headers: { [TICK_HEADER]: pass } });
  expect(await check.json()).toEqual({ ok: true, sent: 0, failed: 0 });

  const url = `/app/events/${eventId}/communications`;
  await gotoAndAssert(page, url);
  const panel = page.getByTestId("miles-reminders-panel");
  await expect(panel).toHaveAttribute("data-on", "false");
  await expect(page.getByTestId("miles-reminders-state")).toContainText("Miles sends nobody anything");
  await expect(page.getByTestId("miles-rung-attendee-24h")).toContainText("Waiting for Scooter’s yes on the words");
  await page.getByTestId("miles-reminders-switch-button").click();
  await expect(panel).toHaveAttribute("data-on", "true");
  await expect(page.getByTestId("miles-reminders-stale")).toHaveCount(0);
  await noSidewaysScroll(page);

  // The operator on shift can stop it, and cannot start it again.
  const context = await browser.newContext();
  const operator = await context.newPage();
  try {
    await loginAsOperator(operator, url);
    await gotoAndAssert(operator, url);
    await operator.getByTestId("miles-reminders-switch-button").click();
    await expect(operator.getByTestId("miles-reminders-panel")).toHaveAttribute("data-on", "false");
    await expect(operator.getByTestId("miles-reminders-switch-button")).toBeDisabled();
  } finally {
    await context.close();
  }
});
