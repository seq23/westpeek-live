import { readFileSync, writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { requiredDay1Default } from "./helpers/day1AccessDefaults";
import { loginAsOperator } from "./helpers/roleJourney";

/**
 * The request desk on a phone, 320 and 390 px: the request form holds back a link in a name, the
 * Spam fold on /app/requests gives a set-aside request back, a request raises the red plan bar only
 * once it is approved, and a client can be archived and restored. There is no AI on a local server, so the set-aside row is put into the file store by
 * hand, which is also why this runs on its own.
 */
const STORE = process.env.AGENCY_EVENT_OS_RUNTIME_STORE_PATH || ".runtime-data/local-playwright-runtime.json";

function seedSetAsideRequest(id: string) {
  const snapshot = JSON.parse(readFileSync(STORE, "utf8"));
  const at = new Date().toISOString();
  snapshot.eventRequests = [
    ...(snapshot.eventRequests || []),
    { id, name: "Smoke TEST sender", email: "smoke-test@example.com", company: "Smoke TEST held back", eventType: "Summit", budgetRange: "under_5k", state: "declined", declineReason: "spam (automatic)", declinedAt: at, botCheck: "unchecked", createdAt: at, updatedAt: at },
  ];
  writeFileSync(STORE, JSON.stringify(snapshot, null, 2));
}

/**
 * The row for a request just sent through the public form. The local server has no database, so the
 * form drafts the event but cannot keep the row: the row is put in by hand, linked to that draft.
 */
function seedWaitingRequest(id: string, company: string) {
  const snapshot = JSON.parse(readFileSync(STORE, "utf8"));
  const draft = (snapshot.runtimeEvents || []).find((event: { name?: string }) => event.name?.includes(company));
  expect(draft?.status, "the form drafted an event").toBe("draft");
  const at = new Date().toISOString();
  snapshot.eventRequests = [
    ...(snapshot.eventRequests || []),
    { id, name: "Smoke TEST plan bar", email: "smoke-test@example.com", company, eventType: "Summit", budgetRange: "under_5k", state: "requested", eventId: draft.id, botCheck: "unchecked", createdAt: at, updatedAt: at },
  ];
  writeFileSync(STORE, JSON.stringify(snapshot, null, 2));
}

/**
 * The row a marked submission leaves in the database, put in by hand for the same reason. It is
 * seeded as "passed": both widths share one local store, and a fifth unchecked row in a day would
 * trip the site's cap on unchecked requests before the next width sends its form.
 */
function seedCheckRow(id: string, company: string, eventId: string) {
  const snapshot = JSON.parse(readFileSync(STORE, "utf8"));
  const at = new Date().toISOString();
  snapshot.eventRequests = [
    ...(snapshot.eventRequests || []),
    { id, name: "Smoke TEST site check", email: "smoke-test@example.com", company, eventType: "Summit", budgetRange: "under_5k", state: "declined", declineReason: "site check (automatic) smoke-run-0001", declinedAt: at, eventId, botCheck: "passed", createdAt: at, updatedAt: at },
  ];
  writeFileSync(STORE, JSON.stringify(snapshot, null, 2));
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function tappable(control: Locator) {
  await expect(control).toBeVisible();
  const box = await control.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
}

/** A short label or badge sits on one line: a word broken in two ("Acti / ve") has two. */
async function oneLine(box: Locator) {
  const lines = await box.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const tops = new Set<number>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) tops.add(Math.round(rect.top));
    }
    return tops.size;
  });
  expect(lines, await box.innerText()).toBe(1);
}

/** Every example inside an empty box can be read to its end. */
async function placeholdersFit(page: Page) {
  const cut = await page.locator("input[placeholder]").evaluateAll((inputs) =>
    (inputs as HTMLInputElement[])
      .filter((input) => input.offsetParent)
      .map((input) => {
        const style = getComputedStyle(input);
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const needs = Math.ceil(pen.measureText(input.placeholder).width);
        const room = Math.floor(input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
        return needs > room ? `${input.placeholder}: needs ${needs}, has ${room}, ${style.fontSize}` : "";
      })
      .filter(Boolean),
  );
  expect(cut).toEqual([]);
}

for (const width of [320, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("a link in a name is held back with a plain line, and nothing typed is lost", async ({ page }) => {
      await gotoAndAssert(page, "/request-event");
      await placeholdersFit(page);
      const name = page.locator("#name");
      await name.fill("Smoke TEST https://claim.example.com/x");
      await page.locator("#email").fill("smoke-test@example.com");
      await page.getByTestId("request-event-budget").selectOption({ index: 1 });
      await page.getByRole("button", { name: /submit event request/i }).click();
      expect(await name.evaluate((input: HTMLInputElement) => input.validationMessage)).toBe("Please put your name here, without a link");
      await expect(page).toHaveURL(/\/request-event$/);
      await expect(name).toHaveValue("Smoke TEST https://claim.example.com/x");
      await fits(page);

      await gotoAndAssert(page, "/request-event?status=link&field=name");
      await expect(page.getByTestId("request-event-link-refused")).toContainText("Please put your name here, without a link, so nothing was sent.");
      await fits(page);
      await page.screenshot({ path: test.info().outputPath(`link-refused-${width}.png`), fullPage: true });
    });

    test("a request set aside as spam sits in its own fold and can be brought back", async ({ page }) => {
      test.setTimeout(90_000);
      const id = `request-smoke-spam-${width}-${Date.now()}`;
      // The server writes the store on the first visit; the row goes in after.
      await loginAsOperator(page, "/app/requests");
      seedSetAsideRequest(id);
      await gotoAndAssert(page, "/app/requests");

      const row = page.getByTestId(`request-spam-row-${id}`);
      await expect(row).toBeHidden();
      const summary = page.getByTestId("request-spam-fold").locator("summary");
      await tappable(summary);
      await summary.click();
      await expect(row).toContainText("Smoke TEST held back");
      await fits(page);
      for (const label of await row.locator("dt").all()) await oneLine(label);
      await page.screenshot({ path: test.info().outputPath(`spam-fold-${width}.png`), fullPage: true });

      const back = row.getByRole("button", { name: "Not spam, bring it back" });
      await tappable(back);
      await back.click();
      await expect(page.getByTestId("request-restored")).toBeVisible();
      await expect(page.getByTestId(`request-row-${id}`)).toHaveAttribute("data-state", "requested");
      await expect(page.getByTestId(`request-not-checked-${id}`)).toContainText("Not checked");
      await expect(row).toHaveCount(0);
      await fits(page);
      await page.screenshot({ path: test.info().outputPath(`brought-back-${width}.png`), fullPage: true });
    });

    test("a request raises the red plan bar once approved, not while waiting or declined", async ({ page }) => {
      test.setTimeout(120_000);
      const company = `Smoke TEST bar ${width} ${Date.now()}`;
      const bar = page.getByTestId("plan-upgrade-banner");
      /** How many events the bar counts; no bar is none. Read only after a fresh load. */
      const counted = async () => ((await bar.count()) ? Number(await bar.getAttribute("data-events")) : 0);
      const look = async (label: string) => {
        await fits(page);
        await page.screenshot({ path: test.info().outputPath(`plan-bar-${label}-${width}.png`) });
        await page.emulateMedia({ colorScheme: "dark" });
        await page.screenshot({ path: test.info().outputPath(`plan-bar-${label}-${width}-dark.png`) });
        await page.emulateMedia({ colorScheme: "light" });
      };
      await loginAsOperator(page, "/app/requests");
      await gotoAndAssert(page, "/app/requests");
      const before = await counted();

      await gotoAndAssert(page, "/request-event");
      await page.locator("#name").fill("Smoke TEST plan bar");
      await page.locator("#email").fill("smoke-test@example.com");
      await page.locator("#company").fill(company);
      await page.locator("#eventType").fill("Summit");
      await page.locator("#eventDate").fill(new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10));
      await page.getByTestId("request-event-budget").selectOption({ index: 1 });
      await page.getByRole("button", { name: /submit event request/i }).click();
      await expect(page).toHaveURL(/status=failed/);
      const id = `request-smoke-bar-${width}-${Date.now()}`;
      seedWaitingRequest(id, company);

      await gotoAndAssert(page, "/app/requests");
      const row = page.getByTestId(`request-row-${id}`);
      await expect(row).toHaveAttribute("data-state", "requested");
      // The draft event exists, so a bar that stays put is a choice and not a missing event.
      await expect(row.locator('a[href^="/app/events/"]')).toBeVisible();
      expect(await counted(), "a request nobody has approved").toBe(before);
      await look("waiting");

      await row.locator('input[name="price"]').fill("4500");
      await row.locator('textarea[name="scopeSummary"]').fill("TEST scope, nothing is being sold.");
      await row.getByRole("button", { name: /approve and send/i }).click();
      await expect(row).toHaveAttribute("data-state", "approved");
      await gotoAndAssert(page, "/app/requests");
      expect(await counted(), "once approved").toBe(before + 1);
      await look("approved");

      await row.locator('input[name="declineReason"]').fill("TEST, not taking it");
      await row.getByRole("button", { name: "Decline", exact: true }).click();
      await expect(row).toHaveAttribute("data-state", "declined");
      await gotoAndAssert(page, "/app/requests");
      expect(await counted(), "once declined").toBe(before);
      await look("declined");
    });

    test("a form marked as a site check is stored put away, behind one line the owner can open", async ({ page }) => {
      test.setTimeout(120_000);
      const company = `Smoke TEST check ${width} ${Date.now()}`;
      await gotoAndAssert(page, "/request-event");
      await page.locator("#name").fill("Smoke TEST site check");
      await page.locator("#email").fill("smoke-test@example.com");
      await page.locator("#company").fill(company);
      await page.locator("#eventType").fill("Summit");
      await page.locator("#eventDate").fill(new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10));
      await page.getByTestId("request-event-budget").selectOption({ index: 1 });
      // What post-land-check adds to the live form: no page renders this field.
      await page.getByTestId("request-event-budget").evaluate((select) => {
        const mark = document.createElement("input");
        mark.type = "hidden";
        mark.name = "siteCheck";
        mark.value = "smoke-run-0001";
        (select as HTMLSelectElement).form!.appendChild(mark);
      });
      await page.getByRole("button", { name: /submit event request/i }).click();
      // The same answer anyone gets here: a local server has no database to keep the row.
      await expect(page).toHaveURL(/status=failed/);
      const snapshot = JSON.parse(readFileSync(STORE, "utf8"));
      const draft = (snapshot.runtimeEvents || []).find((event: { name?: string }) => event.name?.includes(company));
      expect(draft?.status, "the mark reached the server with the form").toBe("archived");

      const id = `request-smoke-check-${width}-${Date.now()}`;
      await loginAsOperator(page, "/app/requests");
      seedCheckRow(id, company, draft.id);
      await gotoAndAssert(page, "/app/requests");
      const row = page.getByTestId(`request-check-row-${id}`);
      await expect(row).toBeHidden();
      await expect(page.getByTestId(`request-row-${id}`)).toHaveCount(0);
      const summary = page.getByTestId("request-check-fold").locator("summary");
      await expect(summary).toHaveText(/^\d+ checks? hidden$/);
      await tappable(summary);
      await summary.click();
      await expect(row).toContainText(company);
      await fits(page);
      await page.screenshot({ path: test.info().outputPath(`check-fold-${width}.png`), fullPage: true });
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: test.info().outputPath(`check-fold-${width}-dark.png`), fullPage: true });
      await page.emulateMedia({ colorScheme: "light" });

      const back = row.getByRole("button", { name: "Not a test, bring it back" });
      await tappable(back);
      await back.click();
      await expect(page.getByTestId("request-restored")).toBeVisible();
      await expect(page.getByTestId(`request-row-${id}`)).toHaveAttribute("data-state", "requested");
      await expect(row).toHaveCount(0);
      await fits(page);
    });

    test("a client can be archived and restored", async ({ page }) => {
      test.setTimeout(90_000);
      // The Clients page opens for the owner (and signed-in team members), not for the launchpad password.
      await gotoAndAssert(page, "/production-access/owner");
      await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
      await page.getByRole("button", { name: /enter owner workspace/i }).click();
      await page.waitForURL(/\/app/, { timeout: 15_000 });
      await gotoAndAssert(page, "/app/clients");
      const name = `Smoke TEST client with a long name ${width} ${Date.now()}`;
      await page.getByLabel("Client name").fill(name);
      await page.getByTestId("create-client-submit").click();
      await expect(page.getByTestId("client-created-notice")).toBeVisible();

      const card = page.locator('[data-testid^="client-card-"]').filter({ hasText: name });
      const archive = card.locator("xpath=..").getByRole("button", { name: "Archive" });
      await tappable(archive);
      await archive.click();
      await expect(page.getByTestId("client-archived-notice")).toContainText("is archived");
      await expect(card).toHaveCount(0);
      const summary = page.getByTestId("archived-clients-fold").locator("summary");
      await tappable(summary);
      await summary.click();
      const archived = page.locator('[data-testid^="archived-client-"]').filter({ hasText: name });
      await expect(archived).toBeVisible();
      await fits(page);
      await page.screenshot({ path: test.info().outputPath(`client-archived-${width}.png`), fullPage: true });

      const restore = archived.getByRole("button", { name: "Restore" });
      await tappable(restore);
      await restore.click();
      await expect(page.getByTestId("client-restored-notice")).toContainText("is back in your clients");
      await expect(card).toBeVisible();
      await oneLine(card.getByText("Active", { exact: true }));
      await fits(page);
    });
  });
}
