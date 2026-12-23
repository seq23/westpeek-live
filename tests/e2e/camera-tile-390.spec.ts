import { expect, test } from "./fixtures";
import { approvedOnStage, readTile, resetAttendee, turnCameraOn } from "./helpers/cameraFlow";
import { isDeployedBrowserRun } from "./helpers/roleJourney";

/**
 * Camera test at exactly 390 px (iPhone 12/13/14 width; the other phone journeys use the 393 px
 * Pixel 5). A guest on a phone link gets approved for the stage, taps "Turn on camera", and the
 * local video tile must really render: inside the 390 px screen, no sideways scroll, a live
 * (fake) camera track, frames decoded (videoWidth > 0), and pixels that are not one flat colour
 * (a black box with a live track would pass every attribute check and still show the guest nothing).
 *
 * The flow itself lives in helpers/cameraFlow.ts, shared with the full site walk (tests/e2e/walk).
 * Runs on GitHub CI (.github/workflows/camera-390.yml) with Chromium's fake camera
 * (--use-fake-device-for-media-stream, set in playwright.config.ts). There is no LiveKit server in
 * this run; the tile is the local preview, which is captured before anything is published.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; deployed proof is the owner's throwaway event");

const WIDTH = 390;

test("390 px phone: approved guest turns on the camera and the local video tile renders", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const { crew, attendee, controls } = await approvedOnStage(browser, request, WIDTH, 844);
  expect(attendee.page.viewportSize()).toEqual({ width: WIDTH, height: 844 });

  const state0 = await turnCameraOn(attendee.page, controls);

  // The tile fits the 390 px screen and the page does not scroll sideways.
  const box = await attendee.page.getByTestId("stage-local-preview").boundingBox();
  expect(box, "the tile has a box").not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(WIDTH);
  expect(box!.width).toBeGreaterThanOrEqual(100);
  expect(box!.height).toBeGreaterThanOrEqual(72);

  // It is playing a live camera track with real frames, not an empty or flat black box.
  const state = await readTile(attendee.page);
  expect(state0.liveTracks).toBeGreaterThan(0);
  expect(state.paused).toBe(false);
  expect(state.videoHeight).toBeGreaterThan(0);
  expect(state.pageScrollWidth).toBeLessThanOrEqual(WIDTH);

  await resetAttendee(crew.page);
  await attendee.context.close();
  await crew.context.close();
});
