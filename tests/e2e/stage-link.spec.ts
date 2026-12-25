import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type Browser, type Page, type TestInfo } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { day1Default } from "./helpers/day1AccessDefaults";
import { asRegisteredAttendee } from "./helpers/persona";
import { isDeployedBrowserRun, loginAsOperator } from "./helpers/roleJourney";

/**
 * The words under the guest's stage follow THIS browser's connection, against a real LiveKit server
 * (they used to read "Live stage connected" whenever the show was live, connected or not).
 * The server is `livekit-server --dev` on this machine (LIVEKIT_SERVER_BIN, keys devkey/secret), started
 * and killed by the test, so a drop is a real drop. Only the app's token request is answered here: the
 * local app runs the mock video provider, so the test signs the token the dev server accepts.
 * CI sets the binary; without it on a developer machine the file is skipped, in CI it fails.
 */
const BIN = process.env.LIVEKIT_SERVER_BIN || "";
const PORT = 7880;
const SERVER = `ws://127.0.0.1:${PORT}`;

test.skip(isDeployedBrowserRun(), "local runtime-store journey with a LiveKit server on this machine");
test.skip(!BIN && !process.env.CI, "set LIVEKIT_SERVER_BIN to a livekit-server binary to run this");
test.describe.configure({ mode: "serial" });

let server: ChildProcess | undefined;

async function startServer() {
  expect(BIN, "LIVEKIT_SERVER_BIN must point at livekit-server").toBeTruthy();
  // The media address is this machine's own network address: a browser cannot reach loopback over ICE.
  server = spawn(BIN, ["--dev", "--bind", "0.0.0.0", ...(process.env.LIVEKIT_NODE_IP ? ["--node-ip", process.env.LIVEKIT_NODE_IP] : [])], { stdio: "ignore" });
  await expect.poll(() => fetch(`http://127.0.0.1:${PORT}`).then((r) => r.status).catch(() => 0), { timeout: 20_000, message: "the LiveKit server answers" }).toBe(200);
}

async function killServer() {
  const running = server;
  server = undefined;
  if (!running || running.exitCode !== null) return;
  const gone = new Promise((resolve) => running.once("exit", resolve));
  running.kill("SIGKILL");
  await gone;
}

test.afterEach(killServer);

function devToken(room: string, identity: string) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "devkey", sub: identity, name: identity, nbf: now - 10, exp: now + 3600, video: { roomJoin: true, room, canSubscribe: true, canPublish: false } })}`;
  return `${body}.${createHmac("sha256", "secret").update(body).digest("base64url")}`;
}

async function createLiveEvent(page: Page, request: APIRequestContext, name: string) {
  await loginAsOperator(page, "/app/events/new");
  await page.getByTestId("when-now").check();
  await page.locator('[name="name"]').fill(name);
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  const eventId = new URL(page.url()).pathname.split("/")[2];
  const body = JSON.stringify({ event: "ingress_started", eventId, stageId: "main-stage", ingressInfo: { roomName: `${eventId}-main-stage` } });
  const secret = process.env.LIVEKIT_WEBHOOK_SECRET || day1Default("LIVEKIT_WEBHOOK_SECRET", "local-playwright-livekit-webhook-secret-1234567890");
  const response = await request.post("/api/video/livekit-webhook", { data: Buffer.from(body), headers: { "content-type": "application/json", "x-livekit-signature": createHmac("sha256", secret).update(body).digest("hex") } });
  expect(response.ok()).toBeTruthy();
  return eventId;
}

/** A guest on the live stage whose token request is held until `release` is called. */
async function guestOnStage(browser: Browser, eventId: string, livekitUrl: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guest = await context.newPage();
  await asRegisteredAttendee(guest, eventId);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await guest.route("**/api/video/livekit-token", async (route) => {
    await held;
    await route.fulfill({ json: { ok: true, result: { token: { token: devToken(`${eventId}-main-stage`, "guest-e2e") }, livekitUrl }, permissions: {} } });
  });
  await gotoAndAssert(guest, `/venue/${eventId}/stage`);
  return { guest, context, release, footer: guest.getByTestId("stage-footer") };
}

async function shot(testInfo: TestInfo, guest: Page, name: string) {
  const path = testInfo.outputPath(`${name}.png`);
  await guest.getByTestId("stage-player").screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test("connecting, connected, dropped, back, lost: the footer says which", async ({ page, browser, request }, testInfo) => {
  test.setTimeout(240_000);
  await startServer();
  const eventId = await createLiveEvent(page, request, `Stage Link ${Date.now()}`);
  const { guest, context, release, footer } = await guestOnStage(browser, eventId, SERVER);

  // The show is live and this browser has not joined: it may not say connected.
  await expect(footer).toHaveText("Connecting to the live stage…");
  await shot(testInfo, guest, "connecting");

  release();
  await expect(footer).toHaveText("Live stage connected", { timeout: 30_000 });
  await shot(testInfo, guest, "connected");

  await killServer();
  await expect(footer).toHaveText("Connection dropped · reconnecting…", { timeout: 30_000 });
  await shot(testInfo, guest, "dropped");

  await startServer();
  await expect(footer).toHaveText("Live stage connected", { timeout: 60_000 });

  await killServer();
  await expect(footer).toHaveText("Connection lost · reload the page to rejoin", { timeout: 120_000 });
  // The words over the picture agree with the footer: nothing comes back by itself now.
  await expect(guest.getByTestId("stage-nobody-on-camera")).toContainText("Reload the page to rejoin the stage.");
  await expect(guest.getByTestId("stage-player")).not.toContainText("by itself");
  await shot(testInfo, guest, "lost");
  await context.close();
});

test("a stage it cannot join says not connected", async ({ page, browser, request }, testInfo) => {
  test.setTimeout(120_000);
  const eventId = await createLiveEvent(page, request, `Stage Link Closed ${Date.now()}`);
  // Nothing listens on port 1.
  const { guest, context, release, footer } = await guestOnStage(browser, eventId, "ws://127.0.0.1:1");
  release();
  await expect(footer).toHaveText("Not connected · reload the page to try again", { timeout: 60_000 });
  await expect(guest.getByTestId("stage-player")).toContainText("The stage has not connected. Reload the page to try again.");
  await expect(guest.getByTestId("stage-player")).not.toContainText("will begin shortly");
  await shot(testInfo, guest, "not-connected");
  await context.close();
});

test("a switch to the backup stream is called a backup, not a connected stage", async ({ page, browser, request }, testInfo) => {
  test.setTimeout(120_000);
  await startServer();
  const eventId = await createLiveEvent(page, request, `Stage Link Backup ${Date.now()}`);
  const { guest, context, release, footer } = await guestOnStage(browser, eventId, SERVER);
  release();
  await expect(footer).toHaveText("Live stage connected", { timeout: 30_000 });

  const switched = await page.request.post("/api/video/stage-stream-fallback", { data: { eventId, signal: "manual_switch_to_cloudflare_stream" } });
  expect(switched.ok()).toBeTruthy();
  await expect(footer).toHaveText("Backup stream", { timeout: 30_000 });
  await shot(testInfo, guest, "backup");
  await context.close();
});
