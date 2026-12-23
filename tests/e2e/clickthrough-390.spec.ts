import { devices, expect, test, type Browser, type Page } from "./fixtures";
import { gotoAndAssert, assertNoAppError } from "./helpers/assertNoAppError";
import { asRegisteredAttendee } from "./helpers/persona";
import { requiredDay1Default } from "./helpers/day1AccessDefaults";
import { grantCrewAccess, isDeployedBrowserRun, loginAsOperator, openConsoleSection } from "./helpers/roleJourney";

/**
 * Click-through at exactly 390 px, page by page, for the two people who open the app on a phone
 * mid-show: an attendee in the venue and the owner on the launchpad (Open Loops row nkgtb7).
 *
 * It does not visit a list of addresses. It starts on a page, finds the links a person can see
 * and tap there, taps each one, and on the page it lands on checks what a person would notice:
 * the page rendered (no error screen, a heading, some words), nothing scrolls sideways, and the
 * browser console stayed clean. Each tap starts again from the page it came from, so one broken
 * link cannot hide the next. Every problem is reported in one run (expect.soft), not one per run.
 *
 * Runs on GitHub CI (.github/workflows/clickthrough-390.yml) against the production build with an
 * empty file store. Its first run found a real defect: /operator-packet scrolled sideways by 41 px
 * (a 45-character file name that could not wrap); the page now wraps it. It never posts a form and never follows a link that signs out, downloads or
 * leaves the site. It needs no LiveKit server.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; deployed proof is the owner's throwaway event");
test.setTimeout(240_000);

const WIDTH = 390;
const EVENT = "event-summit";
const MAX_TAPS = 14;

/** Links a click-through must not follow: they sign someone out, download a file or call the API. */
const NEVER_TAP = /(^\/api\/)|logout|log-out|sign-?out|\.(pdf|ics|csv|zip|png|jpe?g|svg|xml|txt)(\?|$)/i;

type Seen = { path: string; problems: string[] };

function watchConsole(page: Page, into: string[]) {
  page.on("pageerror", (error) => into.push(`uncaught error: ${error.message.slice(0, 160)}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // A poll or a media socket with no LiveKit server behind it is the CI setup, not the page.
    if (/Failed to load resource|livekit|websocket|ERR_CONNECTION|net::/i.test(text)) return;
    into.push(`console error: ${text.slice(0, 160)}`);
  });
}

// THROWAWAY mutation run: the asks panel is forced 700 px wide. Never merge.
/** The same-origin links a person can see on the page right now, as paths, in page order. */
async function visibleLinks(page: Page, from: string) {
  const hrefs = await page.locator("a[href]:visible").evaluateAll((links) => links.map((link) => link.getAttribute("href") || ""));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const href of hrefs) {
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    let url: URL;
    try { url = new URL(href, page.url()); } catch { continue; }
    if (url.origin !== new URL(page.url()).origin) continue;
    const path = `${url.pathname}${url.search}`;
    if (url.pathname === from || NEVER_TAP.test(path) || seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

/** What a person notices on the page they landed on. */
async function inspect(page: Page, label: string, console: string[]) {
  await assertNoAppError(page);
  const heading = await page.locator("h1, h2").first().innerText({ timeout: 10_000 }).catch(() => "");
  expect.soft(heading.trim().length, `${label}: the page has a heading`).toBeGreaterThan(0);
  const words = (await page.locator("body").innerText()).trim().split(/\s+/).length;
  expect.soft(words, `${label}: the page has words on it`).toBeGreaterThan(8);
  const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
  expect.soft(widths.screen, `${label}: the phone screen is ${WIDTH} px wide`).toBe(WIDTH);
  expect.soft(widths.page, `${label}: nothing scrolls sideways (page ${widths.page} px, screen ${widths.screen} px)`).toBeLessThanOrEqual(WIDTH);
  expect.soft(console, `${label}: the browser console stayed clean`).toEqual([]);
}

/**
 * Starts on `start`, taps each visible link in turn (up to MAX_TAPS) and inspects where it lands.
 * Returns what it tapped, so the test can prove it did not pass by tapping nothing.
 */
async function clickThrough(page: Page, start: string, prepare?: () => Promise<void>) {
  const tapped: Seen[] = [];
  const console: string[] = [];
  watchConsole(page, console);
  await gotoAndAssert(page, start);
  if (prepare) await prepare();
  await inspect(page, `start ${start}`, console.splice(0));
  const links = (await visibleLinks(page, start)).slice(0, MAX_TAPS);
  for (const path of links) {
    await gotoAndAssert(page, start);
    if (prepare) await prepare();
    const link = page.locator(`a[href="${path}"]:visible`).first();
    const [response] = await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null),
      link.click({ timeout: 10_000 }),
    ]);
    // A client-side route change gives no navigation event; give it the same moment a person would.
    if (!response) await page.waitForLoadState("domcontentloaded");
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    const landed = new URL(page.url()).pathname;
    expect.soft(response?.status() ?? 200, `${start} -> ${path}: the page answered`).toBeLessThan(400);
    await inspect(page, `${start} -> ${path} (landed on ${landed})`, console.splice(0));
    tapped.push({ path, problems: [] });
  }
  return tapped;
}

async function phone(browser: Browser) {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: WIDTH, height: 844 } });
  return { context, page: await context.newPage() };
}

test("an attendee on a 390 px phone taps through the venue, page by page", async ({ browser }) => {
  const { context, page } = await phone(browser);
  try {
    await asRegisteredAttendee(page, EVENT);
    const tapped = await clickThrough(page, `/venue/${EVENT}/lobby`);
    // A click-through that tapped nothing proves nothing: the venue's lobby offers many ways on.
    expect(tapped.length, "the lobby offered links to tap").toBeGreaterThanOrEqual(3);
  } finally {
    await context.close();
  }
});

test("the owner on a 390 px phone taps through the launchpad, page by page", async ({ browser }) => {
  const { context, page } = await phone(browser);
  try {
    await loginAsOperator(page);
    const open = async () => {
      for (const id of ["demo", "set-up", "diagnostics", "people-data"]) await openConsoleSection(page, id);
    };
    const tapped = await clickThrough(page, "/production-access/launchpad", open);
    expect(tapped.length, "the launchpad offered links to tap").toBeGreaterThanOrEqual(3);
  } finally {
    await context.close();
  }
});

/**
 * The screens the Miles work changed, opened by name at 390 px: the owner's inbox (the asks), Settings
 * (with the owner-reach warning) and the crew's run of show. Same four checks as every page above:
 * it rendered, nothing scrolls sideways, the console stayed clean, and there is something to tap.
 */
async function openScreen(page: Page, path: string, label: string) {
  const console: string[] = [];
  watchConsole(page, console);
  await gotoAndAssert(page, path);
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  expect.soft(new URL(page.url()).pathname, `${label}: stayed on its own page (no bounce to a gate)`).toBe(path.split("#")[0]);
  await inspect(page, label, console);
  const controls = await page.locator("a[href]:visible, button:visible").count();
  expect.soft(controls, `${label}: there is at least one control to tap`).toBeGreaterThan(0);
}

test("the owner's inbox and Settings, and the crew's run of show, open cleanly on a 390 px phone", async ({ browser }) => {
  const owner = await phone(browser);
  try {
    await gotoAndAssert(owner.page, "/production-access/owner");
    await owner.page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
    await owner.page.getByRole("button", { name: /enter owner workspace/i }).click();
    await owner.page.waitForURL(/\/app/, { timeout: 15_000 });
    await openScreen(owner.page, `/app/events/${EVENT}/inbox`, "owner inbox");
    await expect(owner.page.getByTestId("asks-panel"), "the inbox shows the asks panel").toBeVisible();
    await openScreen(owner.page, "/app/settings", "owner settings");
  } finally {
    await owner.context.close();
  }
  const crew = await phone(browser);
  try {
    await grantCrewAccess(crew.page, "producer", EVENT);
    await openScreen(crew.page, `/crew/events/${EVENT}/run-of-show`, "crew run of show");
  } finally {
    await crew.context.close();
  }
});
