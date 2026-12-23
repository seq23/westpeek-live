import { createHmac } from "node:crypto";
import { devices, expect, test, type APIRequestContext, type Browser, type Page } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { asRegisteredAttendee } from "./helpers/persona";
import { day1Default } from "./helpers/day1AccessDefaults";
import { grantCrewAccess, isDeployedBrowserRun } from "./helpers/roleJourney";

/**
 * Camera test at exactly 390 px (iPhone 12/13/14 width; the other phone journeys use the 393 px
 * Pixel 5). A guest on a phone link gets approved for the stage, taps "Turn on camera", and the
 * local video tile must really render: inside the 390 px screen, no sideways scroll, a live
 * (fake) camera track, frames decoded (videoWidth > 0), and pixels that are not one flat colour
 * (a black box with a live track would pass every attribute check and still show the guest nothing).
 *
 * Runs on GitHub CI (.github/workflows/camera-390.yml) with Chromium's fake camera
 * (--use-fake-device-for-media-stream, set in playwright.config.ts). There is no LiveKit server in
 * this run; the tile is the local preview, which is captured before anything is published.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; deployed proof is the owner's throwaway event");

const WIDTH = 390;
const EVENT = "event-summit";
const ATTENDEE_ID = `e2e-attendee-${EVENT}`;
const STAGE = `/venue/${EVENT}/stage`;
const CREW = `/crew/events/${EVENT}`;

function sign(body: string) {
  const secret = process.env.LIVEKIT_WEBHOOK_SECRET || day1Default("LIVEKIT_WEBHOOK_SECRET", "local-playwright-livekit-webhook-secret-1234567890");
  return createHmac("sha256", secret).update(body).digest("hex");
}

async function stageLive(request: APIRequestContext) {
  const body = JSON.stringify({ event: "ingress_started", eventId: EVENT, stageId: "main-stage", ingressInfo: { roomName: `${EVENT}-main-stage` } });
  const response = await request.post("/api/video/livekit-webhook", { data: Buffer.from(body), headers: { "content-type": "application/json", "x-livekit-signature": sign(body) } });
  expect(response.ok()).toBeTruthy();
}

async function phoneAttendee(browser: Browser) {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: WIDTH, height: 844 }, permissions: ["camera", "microphone"] });
  const page = await context.newPage();
  await asRegisteredAttendee(page, EVENT);
  return { context, page };
}

async function crewPage(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await grantCrewAccess(page, "producer", EVENT);
  await gotoAndAssert(page, CREW);
  return { context, page };
}

async function expectRosterStatus(page: Page, status: string) {
  await expect(page.getByTestId(`roster-status-${ATTENDEE_ID}`)).toHaveAttribute("data-live-status", status);
}

async function resetAttendee(page: Page) {
  const reset = page.getByTestId(`roster-reset-${ATTENDEE_ID}`);
  if (await reset.count()) { await reset.click(); await expectRosterStatus(page, "open"); }
}

async function openRequests(page: Page) {
  const form = page.getByTestId("live-room-control-forms").locator("form").first();
  const camera = form.locator('input[name="globalCameraEnabled"]');
  const mic = form.locator('input[name="globalMicrophoneEnabled"]');
  const kill = form.locator('input[name="emergencyPublishingDisabled"]');
  if (!(await camera.isChecked()) || !(await mic.isChecked()) || (await kill.isChecked())) {
    await camera.setChecked(true); await mic.setChecked(true); await kill.setChecked(false);
    await form.getByRole("button", { name: "Save main stage controls" }).click();
    await expect(page.getByTestId("live-room-control-forms").locator("form").first().locator('input[name="globalCameraEnabled"]')).toBeChecked();
  }
}

/** What the tile is showing right now: track state, decoded size, and how many different colours a 32x24 sample holds. */
async function readTile(page: Page) {
  return page.getByTestId("stage-local-preview").evaluate((node) => {
    const video = node as HTMLVideoElement;
    const stream = video.srcObject as MediaStream | null;
    const liveTracks = stream ? stream.getVideoTracks().filter((track) => track.readyState === "live").length : 0;
    let colours = 0;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const canvas = document.createElement("canvas");
      canvas.width = 32; canvas.height = 24;
      const context = canvas.getContext("2d");
      if (context) {
        context.drawImage(video, 0, 0, 32, 24);
        const data = context.getImageData(0, 0, 32, 24).data;
        const seen = new Set<number>();
        for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        colours = seen.size;
      }
    }
    return { liveTracks, videoWidth: video.videoWidth, videoHeight: video.videoHeight, paused: video.paused, colours, pageScrollWidth: document.documentElement.scrollWidth };
  });
}

test("390 px phone: approved guest turns on the camera and the local video tile renders", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const crew = await crewPage(browser);
  await resetAttendee(crew.page);
  await openRequests(crew.page);
  await stageLive(request);

  const attendee = await phoneAttendee(browser);
  expect(attendee.page.viewportSize()).toEqual({ width: WIDTH, height: 844 });
  await gotoAndAssert(attendee.page, STAGE);

  // The first-visit welcome sits over the stage until it is dismissed.
  const welcome = attendee.page.getByTestId("venue-welcome");
  await expect(welcome).toBeVisible();
  await welcome.getByTestId("venue-welcome-dismiss").click();
  await expect(welcome).toHaveCount(0);

  await attendee.page.getByTestId("attendee-stage-request-button").click();
  await expect(attendee.page.getByTestId("attendee-stage-request-pending")).toBeVisible();
  await expect(attendee.page.getByTestId("attendee-stage-controls")).toHaveCount(0);

  await gotoAndAssert(crew.page, CREW);
  await crew.page.getByTestId(`pending-request-${ATTENDEE_ID}`).getByRole("button", { name: "Approve" }).click();
  await expectRosterStatus(crew.page, "approved_to_publish");

  const controls = attendee.page.getByTestId("attendee-stage-controls");
  await expect(controls).toBeVisible({ timeout: 20_000 });
  await expect(controls).toHaveAttribute("data-camera", "off");
  // Nothing is captured until the guest taps: no tile yet.
  await expect(attendee.page.getByTestId("stage-local-preview")).toHaveCount(0);

  await controls.getByTestId("stage-camera-toggle").click();
  await expect(controls).toHaveAttribute("data-camera", "on", { timeout: 15_000 });

  const tile = attendee.page.getByTestId("stage-local-preview");
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();

  // The tile fits the 390 px screen and the page does not scroll sideways.
  const box = await tile.boundingBox();
  expect(box, "the tile has a box").not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(WIDTH);
  expect(box!.width).toBeGreaterThanOrEqual(100);
  expect(box!.height).toBeGreaterThanOrEqual(72);

  // It is playing a live camera track with real frames, not an empty or flat black box.
  await expect.poll(async () => (await readTile(attendee.page)).liveTracks, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await readTile(attendee.page)).videoWidth, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await readTile(attendee.page)).colours, { timeout: 15_000, message: "the tile shows a picture, not one flat colour" }).toBeGreaterThan(2);
  const state = await readTile(attendee.page);
  expect(state.paused).toBe(false);
  expect(state.videoHeight).toBeGreaterThan(0);
  expect(state.pageScrollWidth).toBeLessThanOrEqual(WIDTH);

  await resetAttendee(crew.page);
  await attendee.context.close();
  await crew.context.close();
});
