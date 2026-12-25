import { expect, test, type Browser, type BrowserContext, type Page } from "../fixtures";
import { approvedOnStage, CAMERA_EVENT } from "../helpers/cameraFlow";
import { requiredDay1Default } from "../helpers/day1AccessDefaults";
import { grantCrewAccess, grantSpecialGuestAccess, isDeployedBrowserRun } from "../helpers/roleJourney";

/**
 * The owner's studio pages, control by control, with the outcome of each checked: the console, the
 * speaker pages, the teleprompter, the camera refused / missing / unsupported, and an ended show
 * with no replay. site-walk.spec.ts crawls the same pages for scroll and runtime errors.
 * Playwright: https://playwright.dev/docs/emulation and
 * https://playwright.dev/docs/api/class-browsercontext
 */
test.skip(isDeployedBrowserRun(), "Writes events and cue cards: never against a deployed site.");
test.skip(!process.env.WALK_RUN, "Runs from .github/workflows/site-walk.yml with WALK_RUN=1.");
test.describe.configure({ mode: "serial" });
test.setTimeout(10 * 60_000);

const SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1440, height: 900 }, small: { width: 320, height: 640 } };
const VIEWPORT = SIZES[(process.env.WALK_VIEWPORT || "phone") as keyof typeof SIZES] || SIZES.phone;
const TOUCH = VIEWPORT.width < 900;

const newContext = (browser: Browser) => browser.newContext({ viewport: VIEWPORT, hasTouch: TOUCH, colorScheme: "dark" as const, ...(browser.browserType().name() === "chromium" ? { permissions: ["camera", "microphone"] } : {}) });

async function ownerPage(browser: Browser) {
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.goto("/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await page.waitForURL(/\/app/);
  return { context, page };
}

async function makeRoom(page: Page, name: string) {
  await page.goto("/app/events/new");
  await page.getByTestId("when-now").check();
  await page.getByLabel(/^Event name/i).fill(name);
  await page.getByLabel(/^Format/i).selectOption("room");
  await page.getByTestId("create-event-submit").click();
  await page.waitForURL((url) => /\/(venue|events)\/(?!new\b)[a-z0-9-]+/.test(url.pathname));
  return (new URL(page.url()).pathname.match(/\/(?:venue|events)\/([a-z0-9-]+)/) as RegExpMatchArray)[1];
}

let shot = 0;
async function noSidewaysScroll(page: Page, where: string) {
  await page.screenshot({ path: `test-results/dark-${String(++shot).padStart(3, "0")}-${where.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png` });
  const { extra, wide } = await page.evaluate(() => {
    const room = document.documentElement.clientWidth;
    const clipped = (el: Element) => { for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true; return false; };
    // Past the edge itself, or a box that fits while its text spills out of it.
    const reach = (el: Element) => Math.max(el.getBoundingClientRect().right, getComputedStyle(el).overflowX === "visible" ? el.getBoundingClientRect().left + el.scrollWidth : 0);
    const past = Array.from(document.querySelectorAll("body *")).filter((el) => reach(el) > room + 1 && !clipped(el));
    // The deepest offenders: what is inside them fits, so they are the thing to fix.
    const deepest = past.filter((el) => !past.some((other) => other !== el && el.contains(other)));
    const name = (el: Element) => `${el.tagName.toLowerCase()} ${el.getAttribute("data-testid") || el.getAttribute("class") || ""} right=${Math.round(reach(el))} "${(el.textContent || "").trim().slice(0, 40)}"`;
    return { extra: document.documentElement.scrollWidth - room, wide: deepest.slice(0, 4).map(name).join(" | ") };
  });
  expect(extra, `${where} scrolls sideways by ${extra} px: ${wide}`).toBeLessThanOrEqual(1);
}

test("a visitor with no sign-in is turned away from every owner page", async ({ browser }) => {
  const context = await newContext(browser);
  const page = await context.newPage();
  for (const path of ["/app/owner", "/app/owner/miles-memory", "/app/events/new", "/app/settings", "/production-access/launchpad", `/app/events/${CAMERA_EVENT}/access`]) {
    await page.goto(path);
    const at = new URL(page.url()).pathname;
    expect(at, `${path} without a sign-in`).not.toBe(path);
    expect(at, `${path} without a sign-in`).toMatch(/^\/production-access/);
  }
  await context.close();
});

test("the owner console: every section chip opens its section, and a copy button can be read", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  await page.goto("/app/owner");
  await noSidewaysScroll(page, "/app/owner");
  for (const id of ["live-now", "events", "crews", "operators", "guests", "networking", "vips", "access-codes", "replays", "settings"]) {
    const section = page.getByTestId(`console-section-${id}`);
    await expect(section).toHaveAttribute("data-hydrated", "true");
    if ((await section.getAttribute("data-open")) === "true") await page.getByTestId(`console-section-${id}-toggle`).click();
    await expect(section, `${id} closed before its chip is tapped`).toHaveAttribute("data-open", "false");
    await page.getByTestId(`console-toc-${id}`).click();
    await expect(section, `the ${id} chip opens its section`).toHaveAttribute("data-open", "true");
    await noSidewaysScroll(page, `/app/owner with ${id} open`);
    const head = await page.getByTestId(`console-section-${id}-toggle`).boundingBox();
    const words = await page.getByTestId(`console-section-${id}-blurb`).boundingBox();
    expect(words?.width ?? 0, `${id}: the description is not squeezed beside Collapse`).toBeGreaterThan((head?.width ?? 0) - 60);
  }

  await page.goto(`/app/events/${CAMERA_EVENT}/overview`);
  await page.getByTestId("command-bar-codes").locator("summary").click();
  const copy = page.getByTestId(/^command-bar-copy-code-/).first();
  await expect(copy).toBeVisible();
  const colours = await copy.evaluate((button) => {
    let node: Element | null = button;
    let background = "rgba(0, 0, 0, 0)";
    while (node && background === "rgba(0, 0, 0, 0)") { background = getComputedStyle(node).backgroundColor; node = node.parentElement; }
    return { text: getComputedStyle(button).color, background };
  });
  expect(colours.text, `Copy is ${colours.text} on ${colours.background}`).not.toBe(colours.background);
  await context.close();
});

test("the owner on a speaker page is told why a name is not saved, never an error page", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  const id = await makeRoom(page, `TEST Studio Speaker ${Date.now() % 100000}`);
  for (const tab of ["teleprompter", "tech-check", "green-room", "backstage"]) {
    await page.goto(`/speaker/events/${id}/${tab}`);
    await noSidewaysScroll(page, `speaker ${tab}`);
    await page.getByTestId("guest-name").fill("TEST Speaker");
    await page.getByTestId("guest-identity-submit").click();
    await expect(page.getByTestId("guest-identity-error"), `${tab} says why nothing was saved`).toContainText("Nothing was saved.");
  }
  await context.close();
});

/** A speaker who has given their name, with three cue cards saved by the crew. */
async function speakerWithCards(browser: Browser) {
  const name = `TEST Cue ${Date.now() % 100000}`;
  const speaker = await newContext(browser);
  const page = await speaker.newPage();
  await grantSpecialGuestAccess(page, "speaker", CAMERA_EVENT);
  await page.goto(`/speaker/events/${CAMERA_EVENT}/teleprompter`);
  await page.getByTestId("guest-name").fill(name);
  await page.getByTestId("guest-company").fill("TEST Co");
  await page.getByTestId("guest-identity-submit").click();
  await expect(page.getByTestId("teleprompter-empty")).toBeVisible();

  const crew = await browser.newContext();
  const desk = await crew.newPage();
  await grantCrewAccess(desk, "producer", CAMERA_EVENT);
  await desk.goto(`/crew/events/${CAMERA_EVENT}`);
  const row = desk.getByTestId(/^speaker-row-/).filter({ hasText: name });
  const speakerId = (await row.getAttribute("data-testid"))!.replace("speaker-row-", "");
  await desk.getByTestId(`speaker-cue-editor-${speakerId}`).locator("summary").click();
  await desk.getByTestId(`cue-cards-input-${speakerId}`).fill(`Open | ${"Thank the host, then say what tonight is. ".repeat(30)}\nStory | The night the servers went down\nClose | Ask for questions`);
  await desk.getByTestId(`save-cue-deck-${speakerId}`).click();
  await expect(row).toContainText("v1 live");
  await crew.close();
  return { speaker, page };
}

async function insideTheScreen(page: Page, testId: string) {
  const control = page.getByTestId(testId);
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  expect(box, `${testId} is on the page`).not.toBeNull();
  expect(box!.x, `${testId} starts on screen`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${testId} ends on screen`).toBeLessThanOrEqual(VIEWPORT.width + 1);
  return control;
}

test("the teleprompter: every control does what it says, inside the screen", async ({ browser }) => {
  const { speaker, page } = await speakerWithCards(browser);
  await page.goto(`/speaker/events/${CAMERA_EVENT}/teleprompter`);
  const prompter = page.getByTestId("speaker-teleprompter");
  const title = page.getByTestId("teleprompter-card-title");
  await expect(prompter).toHaveAttribute("data-hydrated", "true");
  const press = async (testId: string) => (await insideTheScreen(page, testId)).click();

  await expect(title).toHaveText("Open");
  await press("teleprompter-next");
  await expect(title).toHaveText("Story");
  await press("teleprompter-prev");
  await expect(title).toHaveText("Open");

  await press("teleprompter-scroll-toggle");
  await expect(prompter).toHaveAttribute("data-scrolling", "true");
  await press("teleprompter-scroll-toggle");
  await expect(prompter).toHaveAttribute("data-scrolling", "false");

  for (const [up, down, attribute] of [["teleprompter-faster", "teleprompter-slower", "data-speed"], ["teleprompter-bigger", "teleprompter-smaller", "data-font-step"]]) {
    const start = Number(await prompter.getAttribute(attribute));
    await press(up);
    await expect.poll(async () => Number(await prompter.getAttribute(attribute)), { message: up }).toBeGreaterThan(start);
    await press(down);
    await expect(prompter, down).toHaveAttribute(attribute, String(start));
  }
  for (const [testId, attribute] of [["teleprompter-mirror", "data-mirror"], ["teleprompter-narrow", "data-narrow"]]) {
    await press(testId);
    await expect(prompter, testId).toHaveAttribute(attribute, "true");
    await press(testId);
    await expect(prompter, testId).toHaveAttribute(attribute, "false");
  }
  const full = page.getByTestId("teleprompter-large-toggle");
  await press("teleprompter-large-toggle");
  await expect(full).toHaveText(/exit full screen/i);
  await noSidewaysScroll(page, "teleprompter full screen");
  await press("teleprompter-large-toggle");
  await expect(full).toHaveText(/^full screen/i);
  await noSidewaysScroll(page, "teleprompter");
  await speaker.close();
});

type Fault = "refused" | "missing" | "unsupported";

/** Stands in for a camera and microphone the browser will not give. */
function breakDevices(target: BrowserContext | Page, fault: Fault) {
  const script = (mode: string) => {
    const reject = () => Promise.reject(new DOMException("TEST device fault", mode === "refused" ? "NotAllowedError" : "NotFoundError"));
    const stub = { getUserMedia: reject, enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, get: () => (mode === "unsupported" ? undefined : stub) });
  };
  return "addCookies" in target ? target.addInitScript(script, fault) : target.evaluate(script, fault);
}

const SAID: Record<Fault, [RegExp, RegExp]> = {
  refused: [/blocked the camera/i, /blocked the microphone/i],
  missing: [/no camera was found/i, /no microphone was found/i],
  unsupported: [/cannot use a camera here/i, /cannot use a microphone here/i],
};

test("the speaker tech check says plainly when the camera or microphone is refused, missing or unsupported", async ({ browser }) => {
  const speaker = await newContext(browser);
  const first = await speaker.newPage();
  await grantSpecialGuestAccess(first, "speaker", CAMERA_EVENT);
  await first.goto(`/speaker/events/${CAMERA_EVENT}/tech-check`);
  if (await first.getByTestId("guest-identity-form").and(first.locator('[data-has-identity="false"]')).count()) {
    await first.getByTestId("guest-name").fill("TEST Tech Check");
    await first.getByTestId("guest-company").fill("TEST Co");
    await first.getByTestId("guest-identity-submit").click();
  }
  await expect(first.getByTestId("speaker-tech-check")).toBeVisible();
  const state = await speaker.storageState();
  await speaker.close();

  for (const fault of ["refused", "missing", "unsupported"] as const) {
    const context = await browser.newContext({ viewport: VIEWPORT, hasTouch: TOUCH, storageState: state });
    await breakDevices(context, fault);
    const page = await context.newPage();
    await page.goto(`/speaker/events/${CAMERA_EVENT}/tech-check`);
    const check = page.getByTestId("speaker-tech-check");
    await check.getByRole("button", { name: "Camera preview" }).click();
    await expect(check, `camera ${fault}`).toContainText(SAID[fault][0]);
    await check.getByRole("button", { name: "Mic meter" }).click();
    await expect(check, `microphone ${fault}`).toContainText(SAID[fault][1]);
    await check.getByRole("button", { name: "Speaker tone" }).click();
    await expect(check).toContainText("Speaker test tone");
    await check.getByRole("button", { name: "Browser + network" }).click();
    await noSidewaysScroll(page, `tech check, camera ${fault}`);
    await page.getByTestId("record-tech-check").click();
    await expect(page.getByTestId("speaker-tech-check-recorded")).toBeVisible();
    await context.close();
  }
});

test("on stage, a refused or missing camera says so and nothing goes on", async ({ browser, request }) => {
  const { crew, attendee, controls } = await approvedOnStage(browser, request, VIEWPORT.width, VIEWPORT.height, undefined, TOUCH);
  for (const fault of ["refused", "missing", "unsupported"] as const) {
    await breakDevices(attendee.page, fault);
    for (let index = 0; index < 2; index += 1) {
      const kind = index === 0 ? "camera" : "mic";
      await controls.getByTestId(`stage-${kind}-toggle`).click();
      await expect(attendee.page.getByTestId("attendee-stage-device-error"), `${kind} ${fault}`).toContainText(SAID[fault][index]);
      await expect(controls).toHaveAttribute(`data-${kind}`, "off");
    }
    await noSidewaysScroll(attendee.page, `stage, camera ${fault}`);
  }
  await attendee.context.close();
  await crew.context.close();
});

test("an ended show with no replay says so everywhere and offers no replay button", async ({ browser }) => {
  const { context, page } = await ownerPage(browser);
  const name = `TEST Studio Ended ${Date.now() % 100000}`;
  const id = await makeRoom(page, name);
  await page.goto(`/crew/events/${id}`);
  await page.getByTestId("end-show-button").and(page.locator(":visible")).first().click();
  await expect(page.locator('[data-testid="end-show-control"][data-show-ended="true"]').first()).toBeAttached();

  const visitor = await newContext(browser);
  const outside = await visitor.newPage();
  await outside.goto(`/events/${id}`);
  await expect(outside.getByTestId("event-ended")).toHaveAttribute("data-replay", "none");
  await expect(outside.getByTestId("event-ended")).toContainText("No replay is posted for it.");
  await expect(outside.getByRole("link", { name: /open replay/i })).toHaveCount(0);
  await noSidewaysScroll(outside, "ended public page");
  await outside.goto(`/venue/${id}/replay`);
  await expect(outside.getByTestId("replay-recording-status"), "the crew's recording note is not shown to a visitor").toHaveCount(0);
  await visitor.close();

  await page.goto(`/venue/${id}/stage`);
  await expect(page.getByText("No replay is posted for this event").first()).toBeVisible();
  await expect(page.getByTestId("venue-state-replay-link")).toHaveCount(0);
  await page.goto(`/venue/${id}/replay`);
  await expect(page.getByText("No replay is posted for this event").first()).toBeVisible();
  await expect(page.getByTestId("replay-recording-status")).toContainText("This app is not recording the show");
  await expect(page.getByTestId("replay-recording-status")).toContainText("a copy may be on Cloudflare Stream");
  await noSidewaysScroll(page, "ended replay page");
  await page.getByTestId("replay-recording-status").screenshot({ path: "test-results/dark-panel-ended-replay.png" });

  await page.goto("/app/owner");
  const replays = page.getByTestId("console-section-replays");
  await expect(replays).toHaveAttribute("data-hydrated", "true");
  await page.getByTestId("console-toc-replays").click();
  await expect(replays).toContainText(name);
  await expect(replays).toContainText("No replay is posted. Recording is not connected.");
  await context.close();
});
