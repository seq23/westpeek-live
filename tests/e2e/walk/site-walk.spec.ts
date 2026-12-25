import { expect, test, type Browser, type Page } from "../fixtures";
import { GUIDES } from "../../../lib/guides/content";
import { approvedOnStage, resetAttendee, turnCameraOn } from "../helpers/cameraFlow";
import { requiredDay1Default } from "../helpers/day1AccessDefaults";
import { asRegisteredAttendee } from "../helpers/persona";
import { grantCrewAccess, grantSpecialGuestAccess, isDeployedBrowserRun } from "../helpers/roleJourney";
import { judge, loadTools, walkPersona, walkSettings, writeReport, type PersonaWalk, type Tools, type WalkFinding, type WalkSettings } from "../helpers/walkKit";

/**
 * The full site walk (Open Loops: "make the scroll check a rule for every walk and do all the walks
 * again with browser as a real e2e user journey"). One person at a time, each on their own
 * sign-in, on one viewport (WALK_VIEWPORT: phone 390, tablet 820, desktop 1440 or small 320) in one
 * browser (Chromium or WebKit), against a production build with an empty file store:
 *
 *   - every page a visible link leads to (a cap per person) is opened, checked (heading, words, no
 *     error screen, no sideways scroll), its same-site links requested (a dead link is a finding),
 *     its safe controls tapped (menus, tabs, disclosures) and its empty required forms refused;
 *   - WALK_ERROR: console errors, uncaught errors, failed requests, same-site 4xx/5xx and broken
 *     images on every step, from seq-bin's walk-watch. Noise is excused only by name, with a reason,
 *     in walk/journeys.json;
 *   - SCROLL_JUMP: seq-bin's scroll check on every page reached, signed in the same way, with a
 *     screenshot per step and a video (the filmstrip, uploaded by the workflow);
 *   - the scripted flows: the three gates refuse a wrong password, a TEST registration reaches the
 *     venue, the camera, microphone, sound and leave controls on Chromium's fake camera (WebKit has
 *     none: it must show its friendly device message instead).
 *
 * Nothing pays, sends or deletes: no payment page is reachable without a checkout button the walk
 * never taps, and the generic pass skips any control whose words say pay, send, delete or save.
 * Runs only on GitHub CI (.github/workflows/site-walk.yml), never on the Mac.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store walk; production is checked by post-land-check");
test.skip(!process.env.WALK_RUN, "the site walk runs in its own workflow (WALK_RUN=1)");
test.setTimeout(15 * 60_000);

const EVENT = "event-summit";
const CAP = Number(process.env.WALK_CAP || 18);
const GUIDE_PAGES = ["/guides", ...GUIDES.map((g) => `/guides/${g.slug}`)];

async function setup(baseURL: string | undefined, browserName: string) {
  const tools = await loadTools();
  const settings = walkSettings(baseURL || "http://localhost:3000", browserName);
  const problems = tools.checkAllowList(settings.allow, [settings.base]);
  expect(problems, "journeys.json allow_errors is valid").toEqual([]);
  expect(Object.keys(tools.VIEWPORTS), "WALK_VIEWPORT is a known viewport").toContain(settings.vpName);
  return { tools, settings };
}

/** Signs in once in a plain context and keeps the cookies, so the walk (and its scroll checks) are that person. */
async function signedIn(browser: Browser, grant: (page: Page) => Promise<void>) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await grant(page);
  const state = await context.storageState();
  await context.close();
  return state;
}

/** A speaker or sponsor enters with the role code and gives their name once; the teleprompter and the rest of the portal know them from then on. */
async function giveYourName(page: Page, role: "speaker" | "sponsor") {
  await page.goto(`/${role}/events/${EVENT}`, { waitUntil: "load" });
  const form = page.getByTestId("guest-identity-form");
  if (!(await form.isVisible().catch(() => false))) return;
  await page.getByTestId("guest-name").fill(`TEST Walk ${role}`);
  await page.getByTestId("guest-company").fill("TEST Walk Co").catch(() => undefined);
  await page.getByTestId("guest-identity-submit").click();
  await page.waitForLoadState("load");
  await expect(form.and(page.locator('[data-has-identity="false"]')), "the guest is known once they have given their name").toHaveCount(0);
}

async function ownerSignIn(page: Page) {
  await page.goto("/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await page.waitForURL(/\/app/, { timeout: 20_000 });
}

function finish(tools: Tools, settings: WalkSettings, walk: PersonaWalk, minPages: number) {
  const verdict = judge(tools, walk);
  writeReport(settings, walk, verdict);
  console.log(`WALK ${walk.persona} ${settings.vpName}/${settings.browserName}: ${walk.pages.length} pages, ${walk.linksChecked} links requested, ${walk.taps} controls tapped, ${walk.forms} empty forms refused, ${walk.scrolled} scroll checks, ${verdict.fails.length} findings, ${verdict.warns.length} warnings, ${verdict.allowed.length} allowed`);
  for (const w of verdict.warns) console.log(`  ${w}`);
  for (const a of verdict.allowed) console.log(`  ${a}`);
  // A walk that reached nothing proves nothing.
  expect(walk.pages.length, `${walk.persona}: the walk reached at least ${minPages} pages (${walk.pages.join(", ")})`).toBeGreaterThanOrEqual(minPages);
  expect(walk.scrolled, `${walk.persona}: every page reached was scroll-checked`).toBe(walk.pages.length);
  expect(verdict.fails, `${walk.persona}: no findings`).toEqual([]);
}

const GATES: Array<{ path: string; fields: Array<[RegExp, string]>; button: RegExp }> = [
  { path: "/production-access/owner", fields: [[/owner master password/i, "TEST-wrong-password"]], button: /enter owner workspace/i },
  { path: "/production-access/operator", fields: [[/operator launchpad password/i, "TEST-wrong-password"]], button: /enter operator launchpad/i },
  { path: "/production-access/special-guest", fields: [[/event code/i, "demo"], [/special guest password/i, "TEST-wrong-password"]], button: /continue to assigned portal/i },
];

test("a visitor with no sign-in walks the public site, is refused at every gate and registers", async ({ browser, baseURL, browserName }) => {
  const { tools, settings } = await setup(baseURL, browserName);
  const starts = ["/", "/pricing", "/how-it-works", "/start", "/request-event", "/join", "/login", "/signup", "/forgot-password", "/terms", "/privacy", "/manual", `/events/demo`, "/production-access", ...GUIDE_PAGES];
  const walk = await walkPersona({
    browser, settings, tools, persona: "public", storageState: undefined, starts, cap: CAP + 24,
    extra: async (page, note) => {
      for (const gate of GATES) {
        await page.goto(gate.path, { waitUntil: "load" });
        for (const [label, value] of gate.fields) await page.getByLabel(label).fill(value);
        await page.getByRole("button", { name: gate.button }).click();
        await page.waitForLoadState("load").catch(() => undefined);
        await page.waitForTimeout(800);
        const stayed = new URL(page.url()).pathname.startsWith("/production-access");
        const said = await page.getByText(/incorrect|invalid|not (accepted|correct|recognised|recognized)|try again|wrong|match|couldn.t|too many|denied/i).first().isVisible().catch(() => false);
        if (!stayed) note(`${gate.path}: a wrong password let the visitor through to ${new URL(page.url()).pathname}`);
        else if (!said) note(`${gate.path}: a wrong password was refused with no sentence saying so`);
      }
      // A marked TEST registration on the local store: three fields, then the venue.
      await page.context().clearCookies();
      await page.goto("/events/demo/register", { waitUntil: "load" });
      await page.getByLabel(/^name/i).fill("TEST Walk Visitor");
      await page.getByTestId("registration-form").getByLabel(/email/i).fill(`test-walk-${settings.vpName}-${settings.browserName}@example.com`);
      await page.getByLabel(/company/i).fill("TEST Walk Co");
      await page.getByRole("button", { name: /submit registration|enter venue|register|join/i }).click();
      await page.waitForURL(/\/venue\//, { timeout: 20_000 }).catch(() => note("registration did not reach the venue"));
      if (!(await page.context().cookies()).some((c) => c.name.includes("attendee_session"))) note("registration set no attendee session");
    },
  });
  finish(tools, settings, walk, 8);
  expect(GUIDE_PAGES.filter((path) => !walk.pages.includes(path)), "every guide page was walked").toEqual([]);
});

// The walk's own widths are 390, 820, 1440 and 320; guides are also read on a 360 px phone.
test("guides fit a 360 px phone, a tablet and a desktop", async ({ page }) => {
  test.skip((process.env.WALK_VIEWPORT || "phone") !== "phone", "one job per browser sets these widths itself");
  for (const [width, height] of [[360, 780], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    for (const path of GUIDE_PAGES) {
      const response = await page.goto(path, { waitUntil: "load" });
      expect(response?.status(), `${path} at ${width}`).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }), `${path} at ${width}`).toBeVisible();
      await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute("href", `https://westpeek.live${path}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} scrolls sideways at ${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

test("a registered attendee walks the venue", async ({ browser, baseURL, browserName }) => {
  const { tools, settings } = await setup(baseURL, browserName);
  const state = await signedIn(browser, async (page) => { await asRegisteredAttendee(page, EVENT); });
  const walk = await walkPersona({ browser, settings, tools, persona: "attendee", storageState: state, starts: [`/venue/${EVENT}/lobby`, `/venue/${EVENT}/stage`], cap: CAP });
  finish(tools, settings, walk, 5);
});

test("the owner walks the workspace: launchpad, inbox, settings and the event's screens", async ({ browser, baseURL, browserName }) => {
  const { tools, settings } = await setup(baseURL, browserName);
  const state = await signedIn(browser, ownerSignIn);
  const starts = [`/app/events/${EVENT}/inbox`, "/app/settings", "/app/events", `/app/events/${EVENT}/overview`, "/production-access/launchpad", "/app/owner", "/app/owner/miles-memory", "/how-miles-works", "/app/events/new", `/app/events/${EVENT}/access`];
  const walk = await walkPersona({ browser, settings, tools, persona: "owner", storageState: state, starts, cap: CAP + 18 });
  finish(tools, settings, walk, 8);
});

test("the crew walks the run of show and the crew pages", async ({ browser, baseURL, browserName }) => {
  const { tools, settings } = await setup(baseURL, browserName);
  const state = await signedIn(browser, async (page) => { await grantCrewAccess(page, "producer", EVENT); });
  const walk = await walkPersona({ browser, settings, tools, persona: "crew", storageState: state, starts: [`/crew/events/${EVENT}/run-of-show`, `/crew/events/${EVENT}`, "/crew"], cap: CAP });
  finish(tools, settings, walk, 3);
});

for (const role of ["speaker", "sponsor", "client"] as const) {
  test(`a ${role} guest walks their portal`, async ({ browser, baseURL, browserName }) => {
    const { tools, settings } = await setup(baseURL, browserName);
    const state = await signedIn(browser, async (page) => { await grantSpecialGuestAccess(page, role, EVENT); if (role !== "client") await giveYourName(page, role); });
    const starts = role === "client" ? ["/production-access/special-guest/preview", "/production-access/special-guest"] : [`/${role}/events/${EVENT}`, `/${role}`, ...(role === "speaker" ? ["teleprompter", "tech-check", "green-room", "backstage"].map((tab) => `/speaker/events/${EVENT}/${tab}`) : [])];
    const walk = await walkPersona({ browser, settings, tools, persona: role, storageState: state, starts, cap: CAP });
    finish(tools, settings, walk, 1);
  });
}

test("the camera, microphone, sound and leave controls on the stage", async ({ browser, request, baseURL, browserName }) => {
  const { tools, settings } = await setup(baseURL, browserName);
  const sink: WalkFinding[] = [];
  const ctx = { step: "camera flow", aborted: new Set<string>() };
  const vp = tools.VIEWPORTS[settings.vpName];
  const watchers: Array<{ checkImages: () => Promise<void> }> = [];
  const onPage = (page: Page) => { watchers.push(tools.watchPage(page, { allowedHosts: settings.allowedHosts, ctx, sink, allow: settings.allow })); };
  const { crew, attendee, controls } = await approvedOnStage(browser, request, vp.width, vp.height, onPage, vp.touch);
  const issues: string[] = [];
  const attrs = (el: ReturnType<Page["getByTestId"]>) => el.evaluate((n) => Object.fromEntries(Array.from(n.attributes).filter((a) => a.name.startsWith("data-") || a.name.startsWith("aria-")).map((a) => [a.name, a.value])));
  try {
    ctx.step = "turn on the camera";
    if (browserName === "chromium") {
      const tile = await turnCameraOn(attendee.page, controls);
      expect(tile.liveTracks, "a live camera track").toBeGreaterThan(0);
      expect(tile.paused, "the tile is playing").toBe(false);
      expect(tile.pageScrollWidth, "the page does not scroll sideways with the tile on").toBeLessThanOrEqual(vp.width);
      for (const id of ["stage-mic-toggle", "stage-sound-toggle"]) {
        ctx.step = `tap ${id}`;
        const button = id === "stage-sound-toggle" ? attendee.page.getByTestId(id) : controls.getByTestId(id); // sound sits on the picture, the others in the controls under it
        if (!(await button.count())) { issues.push(`${id} is missing from the stage controls`); continue; }
        const before = await attrs(button);
        await button.click({ timeout: 10_000 });
        await attendee.page.waitForTimeout(400);
        const after = await attrs(button);
        if (JSON.stringify(before) === JSON.stringify(after)) issues.push(`${id} was tapped and nothing about it changed (${JSON.stringify(before)})`);
        await button.click({ timeout: 10_000 });
        await attendee.page.waitForTimeout(300);
        if (JSON.stringify(await attrs(button)) !== JSON.stringify(before)) issues.push(`${id} did not return to its first state on the second tap`);
      }
      ctx.step = "turn the camera off";
      await controls.getByTestId("stage-camera-toggle").click({ timeout: 10_000 });
      await expect(controls, "camera off again").toHaveAttribute("data-camera", "off", { timeout: 10_000 });
      await expect(attendee.page.getByTestId("stage-local-preview"), "the tile goes away").toHaveCount(0, { timeout: 10_000 });
      // With nothing on, there is nothing to leave: the button says so by being disabled (the app's rule).
      await expect(controls.getByTestId("stage-leave"), "Leave the stage is disabled while camera and mic are both off").toBeDisabled({ timeout: 5_000 });
      ctx.step = "turn the camera on again, then leave the stage";
      await turnCameraOn(attendee.page, controls);
      await expect(controls.getByTestId("stage-leave"), "Leave the stage is enabled while on stage").toBeEnabled({ timeout: 10_000 });
      await controls.getByTestId("stage-leave").click({ timeout: 10_000 });
      await expect(controls, "leaving turns the camera off").toHaveAttribute("data-camera", "off", { timeout: 10_000 });
      await expect(attendee.page.getByTestId("attendee-stage-notice"), "leaving says so").toContainText(/you left the stage/i, { timeout: 10_000 });
    } else {
      // WebKit has no fake camera: tapping must end in a friendly message, never a blank or a crash.
      ctx.step = "turn on the camera (no camera on this browser)";
      await controls.getByTestId("stage-camera-toggle").click({ timeout: 10_000 });
      const outcome = await Promise.race([
        attendee.page.getByTestId("attendee-stage-device-error").waitFor({ state: "visible", timeout: 15_000 }).then(() => "message"),
        expect(controls).toHaveAttribute("data-camera", "on", { timeout: 15_000 }).then(() => "on"),
      ]).catch(() => "nothing");
      if (outcome === "nothing") issues.push("the camera was tapped and the page showed neither the camera nor a device message");
    }
    for (const w of watchers) await w.checkImages();
  } finally {
    await resetAttendee(crew.page).catch(() => undefined);
    await attendee.context.close();
    await crew.context.close();
  }
  const open = tools.open(sink).map((f) => tools.line(f));
  console.log(`WALK camera ${settings.vpName}/${browserName}: ${issues.length + open.length} findings`);
  expect([...issues, ...open], "camera flow: no findings").toEqual([]);
});
