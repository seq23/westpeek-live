import { createHmac } from "node:crypto";
import { devices, expect, type APIRequestContext, type Browser, type Page } from "../fixtures";
import { gotoAndAssert } from "./assertNoAppError";
import { day1Default } from "./day1AccessDefaults";
import { asRegisteredAttendee } from "./persona";
import { grantCrewAccess } from "./roleJourney";

/**
 * The camera journey, written once: camera-tile-390.spec.ts (390 px, one tile check) and the full
 * site walk (tests/e2e/walk) both use it, so the stage controls have one set of selectors.
 * Chromium's fake camera and microphone (playwright.config.ts) stand in for hardware; there is no
 * LiveKit server, so the tile is the local preview, captured before anything is published.
 */
export const CAMERA_EVENT = "event-summit";
export const CAMERA_ATTENDEE_ID = `e2e-attendee-${CAMERA_EVENT}`;
export const STAGE = `/venue/${CAMERA_EVENT}/stage`;
export const CREW = `/crew/events/${CAMERA_EVENT}`;

function sign(body: string) {
  const secret = process.env.LIVEKIT_WEBHOOK_SECRET || day1Default("LIVEKIT_WEBHOOK_SECRET", "local-playwright-livekit-webhook-secret-1234567890");
  return createHmac("sha256", secret).update(body).digest("hex");
}

export async function stageLive(request: APIRequestContext) {
  const body = JSON.stringify({ event: "ingress_started", eventId: CAMERA_EVENT, stageId: "main-stage", ingressInfo: { roomName: `${CAMERA_EVENT}-main-stage` } });
  const response = await request.post("/api/video/livekit-webhook", { data: Buffer.from(body), headers: { "content-type": "application/json", "x-livekit-signature": sign(body) } });
  expect(response.ok()).toBeTruthy();
}

export type OnPage = (page: Page) => void;

export async function phoneAttendee(browser: Browser, width = 390, height = 844, onPage?: OnPage, mobile = true) {
  const context = await browser.newContext({ ...(mobile ? devices["Pixel 5"] : {}), viewport: { width, height }, ...(browser.browserType().name() === "chromium" ? { permissions: ["camera", "microphone"] } : {}) });
  const page = await context.newPage();
  onPage?.(page);
  await asRegisteredAttendee(page, CAMERA_EVENT);
  return { context, page };
}

export async function crewPage(browser: Browser, onPage?: OnPage) {
  const context = await browser.newContext();
  const page = await context.newPage();
  onPage?.(page);
  await grantCrewAccess(page, "producer", CAMERA_EVENT);
  await gotoAndAssert(page, CREW);
  return { context, page };
}

export async function expectRosterStatus(page: Page, status: string) {
  await expect(page.getByTestId(`roster-status-${CAMERA_ATTENDEE_ID}`)).toHaveAttribute("data-live-status", status);
}

export async function resetAttendee(page: Page) {
  const reset = page.getByTestId(`roster-reset-${CAMERA_ATTENDEE_ID}`);
  if (await reset.count()) { await reset.click(); await expectRosterStatus(page, "open"); }
}

export async function openRequests(page: Page) {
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
export async function readTile(page: Page) {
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

/**
 * Crew opens requests and the stage goes live; the attendee asks, crew approves, the attendee's
 * controls appear (camera off). Returns both pages; the caller closes both contexts.
 */
export async function approvedOnStage(browser: Browser, request: APIRequestContext, width = 390, height = 844, onPage?: OnPage, mobile = true) {
  const crew = await crewPage(browser, onPage);
  await resetAttendee(crew.page);
  await openRequests(crew.page);
  await stageLive(request);

  const attendee = await phoneAttendee(browser, width, height, onPage, mobile);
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
  await crew.page.getByTestId(`pending-request-${CAMERA_ATTENDEE_ID}`).getByRole("button", { name: "Approve" }).click();
  await expectRosterStatus(crew.page, "approved_to_publish");

  const controls = attendee.page.getByTestId("attendee-stage-controls");
  await expect(controls).toBeVisible({ timeout: 20_000 });
  await expect(controls).toHaveAttribute("data-camera", "off");
  // Nothing is captured until the guest taps: no tile yet.
  await expect(attendee.page.getByTestId("stage-local-preview")).toHaveCount(0);
  return { crew, attendee, controls };
}

/** Taps "Turn on camera" and waits for a live, non-flat local tile. Returns the final tile reading. */
export async function turnCameraOn(page: Page, controls = page.getByTestId("attendee-stage-controls")) {
  await controls.getByTestId("stage-camera-toggle").click();
  await expect(controls).toHaveAttribute("data-camera", "on", { timeout: 15_000 });
  const tile = page.getByTestId("stage-local-preview");
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();
  await expect.poll(async () => (await readTile(page)).liveTracks, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await readTile(page)).videoWidth, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await readTile(page)).colours, { timeout: 15_000, message: "the tile shows a picture, not one flat colour" }).toBeGreaterThan(2);
  return readTile(page);
}
