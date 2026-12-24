import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, expect, test, type Page } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { requiredDay1Default } from "./helpers/day1AccessDefaults";
import { grantCrewAccess, grantSpecialGuestAccess, isDeployedBrowserRun, loginAsOperator, openStageChat } from "./helpers/roleJourney";

/**
 * Miles, the button concierge (phase 3), as two customers live it, and the producer's phone:
 *
 * 1. A sponsor's marketing lead, two days before a Room: "can our logo be on screen, and can we get
 *    5 extra minutes?" → their signed package word for word, a named owner and time, no soft yes,
 *    and the owner's answer back in the same place.
 * 2. An attendee asking "are you a real person?" → no, in the first words, and a person gets it.
 * 3. A client taps Talk to a person during the show → an encrypted push reaches the producer's phone,
 *    timed under 60 seconds, and the client's Live now card shows who has it.
 *
 * Google's and Apple's push services cannot be reached from a test browser, so a local HTTP server
 * stands in for one. Everything around it is real: the app's signed, encrypted request, this file's
 * own decryption of it (written apart from the app's), and the service worker showing the alert.
 * No email can leave: this server has no mail key.
 */
test.skip(isDeployedBrowserRun(), "local runtime-store journey; the deployed proof is the owner's own phone in the rehearsal");

// A tap that cannot happen fails here in seconds, by name, not at the end of the whole test.
test.use({ actionTimeout: 15_000 });

const DISCLOSURE = "I'm an AI assistant, not a person.";
const STANDING_LINE = "Miles is an AI assistant and can't agree to prices, packages, schedule changes or any terms. Only Scooter or Sequoia can, in writing.";

async function createEvent(page: Page, name: string, options: { client?: string; daysAhead?: number } = {}) {
  await loginAsOperator(page, "/app/events/new");
  await page.getByTestId("create-event-name").fill(name);
  if (options.client) await page.locator('[name="clientName"]').fill(options.client);
  if (options.daysAhead) {
    await page.getByTestId("when-later").check();
    await page.locator('[name="startAt"]').fill(new Date(Date.now() + options.daysAhead * 86_400_000).toISOString().slice(0, 16));
  } else {
    await page.getByTestId("when-now").check();
  }
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(options.daysAhead ? /\/app\/events\/(?!new)[a-z0-9-]+/ : /\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  const parts = new URL(page.url()).pathname.split("/");
  return options.daysAhead ? parts[3] : parts[2];
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** Presses until React has hydrated and the form is really open. */
async function openPersonForm(page: Page) {
  await expect(async () => {
    await page.getByTestId("miles-button-person").click();
    await expect(page.getByTestId("miles-note")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test("a sponsor two days out: the package word for word, the ask with a named owner and time, no soft yes, and the answer comes back", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const eventId = await createEvent(page, `Miles Room ${Date.now()}`, { daysAhead: 2 });

  const context = await browser.newContext();
  const sponsor = await context.newPage();
  await grantSpecialGuestAccess(sponsor, "sponsor", eventId);
  await gotoAndAssert(sponsor, `/sponsor/events/${eventId}`);
  await sponsor.getByTestId("guest-name").fill("Dana Sponsor");
  await sponsor.getByTestId("guest-company").fill("Acme Cloud");
  await sponsor.getByTestId("guest-identity-submit").click();
  const miles = sponsor.getByTestId("miles-concierge");
  await expect(miles).toBeVisible();

  // The first screen, before any tap: what he is, what he can't do, and the way to a person.
  await expect(miles).toContainText("AI producer");
  await expect(sponsor.getByTestId("miles-first-message")).toContainText(DISCLOSURE);
  await expect(sponsor.getByTestId("miles-standing-line")).toHaveText(STANDING_LINE);
  await expect(sponsor.getByTestId("miles-button-person")).toBeVisible();

  // The workspace types what the signed terms include; a price is refused.
  await gotoAndAssert(page, `/app/events/${eventId}/sponsors`);
  await page.getByTestId("sponsor-package-text").fill("Lead package for $15,000");
  await page.getByTestId("sponsor-package-save").click();
  await expect(page.getByTestId("sponsor-package-result")).toContainText(/price|money/i);
  await page.getByTestId("sponsor-package-text").fill("Logo on the holding slide and one on-stage mention");
  await page.getByTestId("sponsor-package-save").click();
  await expect(page.getByTestId("sponsor-package-result")).toContainText("Saved.");

  await sponsor.getByTestId("miles-button-package").click();
  await expect(sponsor.getByTestId("miles-answer")).toContainText("Your signed package says: Logo on the holding slide and one on-stage mention.");
  await sponsor.getByTestId("miles-button-start_time").click();
  await expect(sponsor.getByTestId("miles-answer")).toContainText(/starts .*That is in about/);

  await openPersonForm(sponsor);
  await sponsor.getByTestId("miles-note").fill("Can our logo be on screen, and can we get 5 extra minutes?");
  await sponsor.getByTestId("miles-send").click();
  const answer = sponsor.getByTestId("miles-answer");
  await expect(answer).toContainText("I can't change the run of show or your package");
  await expect(answer).toContainText(/I've sent this to Sequoia, who will reply here by \d{1,2}:\d{2} [AP]M/);
  await expect(answer).not.toContainText(/probably|should be fine|let me see/i);
  await expect(sponsor.getByTestId("miles-ask-owner")).toContainText("With Sequoia. Reply by");

  // The owner reads and answers it in the event's inbox; the sponsor sees it without reloading.
  await gotoAndAssert(page, `/app/events/${eventId}/inbox`);
  const row = page.getByTestId("ask-row");
  await expect(row).toHaveAttribute("data-owner", "sequoia");
  await expect(row).toContainText("5 extra minutes");
  await row.getByTestId("ask-reply").fill("Your logo is on the holding slide. I will call you about the minutes.");
  await row.getByTestId("ask-replied-by").fill("Sequoia");
  await row.getByTestId("ask-reply-send").click();
  await expect(sponsor.getByTestId("miles-ask-reply")).toContainText("Sequoia replied: Your logo is on the holding slide. I will call you about the minutes.", { timeout: 25_000 });
  await page.reload();
  await page.getByTestId("miles-log").locator("summary").click();
  await expect(page.getByTestId("miles-log-row")).toHaveCount(3); // package, start time, person

  for (const width of [390, 320]) {
    await sponsor.setViewportSize({ width, height: 844 });
    await noSidewaysScroll(sponsor);
    await expect(sponsor.getByTestId("miles-first-message")).toBeVisible();
    for (const button of ["start_time", "join", "package", "person"]) {
      const box = await sponsor.getByTestId(`miles-button-${button}`).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? width + 1)).toBeLessThanOrEqual(width);
    }
  }
  await context.close();
});

test("an attendee asks 'are you a real person?': told no at once, and the event's host gets it", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const eventId = await createEvent(page, `Miles Attendee ${Date.now()}`);

  const context = await browser.newContext();
  const attendee = await context.newPage();
  await gotoAndAssert(attendee, `/events/${eventId}/register`);
  await attendee.locator('[name="name"]').fill("Ada Lovelace");
  await attendee.getByTestId("registration-form").locator('[name="email"]').fill(`ada-${Date.now()}@example.com`);
  await attendee.locator('[name="company"]').fill("Analytical Engines");
  await attendee.getByRole("button", { name: /submit registration/i }).click();
  await expect(attendee).toHaveURL(/\/lobby\?registered=1/);

  // On the stage he sits closed in the chat, so the room's conversation stays first.
  await gotoAndAssert(attendee, `/venue/${eventId}/stage`);
  await openStageChat(attendee);
  const miles = attendee.getByTestId("miles-concierge").filter({ visible: true });
  await expect(miles).toContainText("I’m an AI assistant");
  await expect(async () => {
    if ((await miles.getAttribute("data-open")) !== "true") await miles.getByTestId("miles-toggle").click();
    await expect(miles).toHaveAttribute("data-open", "true", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(miles.getByTestId("miles-first-message")).toContainText(DISCLOSURE);

  await gotoAndAssert(attendee, `/venue/${eventId}/help`);
  await openPersonForm(attendee);
  await attendee.getByTestId("miles-note").fill("are you a real person?");
  await attendee.getByTestId("miles-send").click();
  await expect(attendee.getByTestId("miles-answer")).toContainText(/^I'm Miles, an AI assistant, not a person/);
  await expect(attendee.getByTestId("miles-ask-owner")).toContainText("Reply by");

  // Somebody else in the same room never sees it.
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await gotoAndAssert(other, `/venue/${eventId}/help`);
  await expect(other.getByTestId("miles-concierge")).toBeVisible();
  await expect(other.getByTestId("miles-ask")).toHaveCount(0);

  // The crew answer it from the run-of-show page.
  const crewContext = await browser.newContext();
  const crew = await crewContext.newPage();
  await grantCrewAccess(crew, "show_caller", eventId);
  await gotoAndAssert(crew, `/crew/events/${eventId}/run-of-show`);
  const row = crew.getByTestId("ask-row");
  await expect(row).toContainText("are you a real person?");
  await row.getByTestId("ask-reply").fill("I am. This is Sam from the crew.");
  await row.getByTestId("ask-reply-send").click();
  await expect(attendee.getByTestId("miles-ask-reply")).toContainText("This is Sam from the crew.", { timeout: 25_000 });

  for (const each of [context, otherContext, crewContext]) await each.close();
});

/** RFC 8291 from the phone's side, on Node's own crypto. */
function decryptPush(body: Buffer, phone: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16);
  const senderKey = body.subarray(21, 21 + body[20]);
  const sealed = body.subarray(21 + body[20]);
  const hkdf = (key: Buffer, by: Buffer, info: Buffer | string, size: number) => Buffer.from(hkdfSync("sha256", key, by, info, size));
  const secret = hkdf(phone.computeSecret(senderKey), auth, Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), senderKey]), 32);
  const opener = createDecipheriv("aes-128-gcm", hkdf(secret, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(secret, salt, "Content-Encoding: nonce\0", 12));
  opener.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([opener.update(sealed.subarray(0, -16)), opener.final()]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
}

/**
 * The producer's phone: a real browser with a real service worker, and a stand-in push service. The
 * suite's headless shell refuses every notification, so this one is the full Chromium, which
 * `playwright install chromium` brings along; FULL_CHROMIUM_PATH points at another one on a laptop.
 */
async function producerPhone() {
  const own = process.env.FULL_CHROMIUM_PATH;
  const browser = await chromium.launch(own ? { executablePath: own } : { channel: "chromium" });
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  const auth = randomBytes(16);
  const context = await browser.newContext();
  await context.grantPermissions(["notifications"]);
  const page = await context.newPage();
  const received: Array<{ headers: Record<string, string | string[] | undefined>; payload: string }> = [];
  let deliver: (payload: string) => Promise<void> = async () => { throw new Error("the service worker is not registered yet"); };

  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", async () => {
      try {
        const payload = decryptPush(Buffer.concat(chunks), keys, auth);
        received.push({ headers: request.headers, payload });
        response.writeHead(201).end();
        await deliver(payload);
      } catch (error) {
        received.push({ headers: request.headers, payload: `could not deliver: ${error}` });
        if (!response.headersSent) response.writeHead(400).end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  const endpoint = `http://localhost:${(server.address() as AddressInfo).port}/push/producer`;

  await page.addInitScript(({ endpoint, p256dh, auth }) => {
    let subscription: unknown = null;
    PushManager.prototype.subscribe = async function (options) {
      if (!options?.userVisibleOnly || (options.applicationServerKey as Uint8Array).length !== 65) throw new Error("bad subscribe options");
      subscription = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh, auth } }), unsubscribe: async () => { subscription = null; return true; } };
      return subscription as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => subscription as PushSubscription | null;
  }, { endpoint, p256dh: keys.getPublicKey().toString("base64url"), auth: auth.toString("base64url") });

  const cdp = await context.newCDPSession(page);
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const live = registrations.filter((entry) => !entry.isDeleted).pop();
    if (live) deliver = async (payload) => { await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(live.scopeURL).origin, registrationId: live.registrationId, data: payload }); };
  });
  await cdp.send("ServiceWorker.enable");
  return { page, received, close: async () => { await browser.close(); await new Promise((resolve) => server.close(resolve)); } };
}

test("a client taps Talk to a person mid-show: the producer's phone shows it in under 60 seconds, and the client sees who has it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const name = `Miles Client ${Date.now()}`;
  const eventId = await createEvent(page, name, { client: name.replace("Miles Client", "Acme") });

  const phone = await producerPhone();
  await gotoAndAssert(phone.page, "/production-access/owner?next=/app/settings");
  await phone.page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await phone.page.getByRole("button", { name: /enter owner workspace/i }).click();
  await expect(phone.page).toHaveURL(/\/app\/settings$/);
  await phone.page.getByTestId("phone-alerts-on").click();
  await expect(phone.page.getByTestId("phone-alerts-result")).toContainText("Alerts are on for this phone.");
  await phone.page.getByTestId("phone-alerts-test").click();
  await expect(phone.page.getByTestId("phone-alerts-result")).toContainText(/Test sent to \d+ of \d+ phone/);
  await expect.poll(() => phone.received.length).toBe(1);

  // The client's own link comes from the event's workspace, as it does for a real client.
  await gotoAndAssert(page, `/app/events/${eventId}`);
  const context = await browser.newContext();
  const client = await context.newPage();
  await grantSpecialGuestAccess(client, "client", eventId);
  await gotoAndAssert(client, `/client/${await clientSlugOf(page, eventId)}/events/${eventId}`);
  await expect(client.getByTestId("show-now-next")).toContainText("Live now");
  await expect(client.getByTestId("client-open-asks")).toContainText("You have no open asks.");
  await expect(client.getByTestId("miles-first-message")).toContainText(DISCLOSURE);

  await openPersonForm(client);
  await client.getByTestId("miles-note").fill("Can we add five minutes to the panel?");
  const tapped = Date.now();
  await client.getByTestId("miles-send").click();
  await expect.poll(() => phone.received.length, { timeout: 60_000, intervals: [100] }).toBe(2);
  const pushedMs = Date.now() - tapped;
  await expect(client.getByTestId("miles-answer")).toContainText("I've sent this to Scooter");

  const push = phone.received[1];
  expect(JSON.parse(push.payload)).toMatchObject({ body: expect.stringContaining("five minutes to the panel") });
  expect(push.headers).toMatchObject({ "content-encoding": "aes128gcm", urgency: "high", authorization: expect.stringMatching(/^vapid t=.+, k=.+$/) });

  // "Shown" is stamped by the service worker itself, after the notification is up.
  const row = phone.page.locator('[data-testid="phone-alert-row"][data-kind="client_ask"]').first();
  await expect(async () => {
    await phone.page.reload();
    await expect(row).toHaveAttribute("data-seconds", /^\d+$/, { timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  const shownSeconds = Number(await row.getAttribute("data-seconds"));
  expect(shownSeconds).toBeLessThan(60);
  expect(pushedMs).toBeLessThan(60_000);
  console.log(`PUSH TIMED: tap to push service ${pushedMs} ms; ask to shown on the phone ${shownSeconds} s (bar: 60 s)`);

  await client.reload();
  await expect(client.getByTestId("client-open-asks")).toContainText("Can we add five minutes to the panel?");
  await expect(client.getByTestId("client-open-asks")).toContainText("Scooter has it. Reply by");
  for (const width of [390, 320]) {
    await client.setViewportSize({ width, height: 844 });
    await noSidewaysScroll(client);
    await expect(client.getByTestId("miles-button-person")).toBeVisible();
  }

  // Their next event: what they asked for last time is there. Another client's event shows nothing.
  for (const next of [{ client: name.replace("Miles Client", "Acme"), remembers: true }, { client: `Other ${Date.now()}`, remembers: false }]) {
    const nextId = await createEvent(page, `Next ${next.client}`, { client: next.client });
    await gotoAndAssert(page, `/app/events/${nextId}`);
    const nextContext = await browser.newContext();
    const again = await nextContext.newPage();
    await grantSpecialGuestAccess(again, "client", nextId);
    await gotoAndAssert(again, `/client/${await clientSlugOf(page, nextId)}/events/${nextId}`);
    await openPersonForm(again);
    if (next.remembers) await expect(again.getByTestId("miles-last-ask")).toHaveText(`Last time, for ${name}, you asked: “Can we add five minutes to the panel?”`);
    else await expect(again.getByTestId("miles-last-ask")).toHaveCount(0);
    await again.setViewportSize({ width: 320, height: 844 });
    await noSidewaysScroll(again);
    await nextContext.close();
  }

  // The kill switch: the operator on shift stops it from Plans & capacity, and only the owner can undo it.
  await gotoAndAssert(page, "/app/capacity");
  const panel = page.getByTestId("miles-ai-panel");
  await expect(panel.getByTestId("miles-ai-state")).toContainText("the cap in force is $0");
  await expect(panel.getByTestId("miles-ai-stored")).toContainText("$25.00 an event and $75.00 a month");
  await expect(panel.getByTestId("miles-ai-month")).toHaveText("$0.00");
  await panel.getByTestId("miles-stop-button").click();
  await expect(panel).toHaveAttribute("data-stopped", "true");
  await expect(panel.getByTestId("miles-stop-button")).toHaveCount(0);
  await gotoAndAssert(phone.page, "/app/settings");
  const ownerPanel = phone.page.getByTestId("miles-ai-panel");
  await expect(ownerPanel.getByTestId("miles-ai-changed")).toContainText("Stopped by Operator");
  await phone.page.setViewportSize({ width: 390, height: 844 });
  await noSidewaysScroll(phone.page);
  await ownerPanel.getByTestId("miles-stop-button").click();
  await expect(ownerPanel).toHaveAttribute("data-stopped", "false");

  await context.close();
  await phone.close();
});

async function clientSlugOf(page: Page, eventId: string) {
  const href = await page.locator(`a[href*="/client/"][href*="/events/${eventId}"]`).first().getAttribute("href");
  const slug = href?.match(/\/client\/([a-z0-9-]+)\/events\//)?.[1];
  expect(slug, "the event's workspace links to its client portal").toBeTruthy();
  return slug!;
}

test("typed questions on a TEST event: the notice comes before the box, no model means a person, and a real event has no box", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const asSponsor = async (eventId: string) => {
    const context = await browser.newContext({ viewport: { width: 320, height: 800 } });
    const sponsor = await context.newPage();
    await grantSpecialGuestAccess(sponsor, "sponsor", eventId);
    await gotoAndAssert(sponsor, `/sponsor/events/${eventId}`);
    await sponsor.getByTestId("guest-name").fill("Dana Sponsor");
    await sponsor.getByTestId("guest-company").fill("Acme Cloud");
    await sponsor.getByTestId("guest-identity-submit").click();
    await expect(sponsor.getByTestId("miles-concierge")).toBeVisible();
    return { context, sponsor };
  };

  const real = await asSponsor(await createEvent(page, `Miles Real ${Date.now()}`, { daysAhead: 2 }));
  await expect(real.sponsor.getByTestId("miles-button-person")).toBeVisible();
  await expect(real.sponsor.getByTestId("miles-ask-form")).toHaveCount(0);
  await real.context.close();

  const test_ = await asSponsor(await createEvent(page, `TEST Miles Typed ${Date.now()}`, { daysAhead: 2 }));
  const sponsor = test_.sponsor;
  const thrown: string[] = [];
  sponsor.on("pageerror", (error) => thrown.push(error.message));
  sponsor.on("console", (message) => { if (message.type() === "error") thrown.push(message.text()); });
  await expect(sponsor.getByTestId("miles-notice")).toContainText("Miles is an AI, not a person.");
  // No Gemini key on this server, so nothing on screen may say Google sees the question.
  await expect(sponsor.getByTestId("miles-notice")).toContainText("Cloudflare");
  await expect(sponsor.getByTestId("miles-notice")).not.toContainText("Google");
  const box = sponsor.getByLabel("Ask Miles about this event");
  await expect(box).toBeVisible();
  await noSidewaysScroll(sponsor);
  // This server has no model, which is the outage a guest must survive: a person, and no stuck button.
  await expect(async () => {
    await box.fill("Is there parking near the venue?");
    await sponsor.getByTestId("miles-ask-send").click();
    await expect(sponsor.getByTestId("miles-answer")).toContainText("who'll reply here by", { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(sponsor.getByTestId("miles-ask").first()).toContainText("Is there parking near the venue?");
  await expect(sponsor.getByTestId("miles-ask-send")).toHaveText("Ask");
  await noSidewaysScroll(sponsor);
  await sponsor.setViewportSize({ width: 390, height: 844 });
  await noSidewaysScroll(sponsor);
  await box.fill("Hola, necesito saber dónde puedo estacionar cerca del lugar del evento, si hay acceso sin escalones para una silla de ruedas y a qué hora abren las puertas, porque llego con mi madre y no queremos quedarnos esperando afuera.");
  await sponsor.getByTestId("miles-ask-send").click();
  await expect(sponsor.getByTestId("miles-ask").filter({ hasText: "estacionar" }).first()).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [320, 390]) {
      await sponsor.setViewportSize({ width, height: 844 });
      await sponsor.emulateMedia({ colorScheme: scheme });
      await noSidewaysScroll(sponsor);
      await sponsor.getByTestId("miles-concierge").screenshot({ path: `test-results/shots/miles-${width}-${scheme}.png` });
    }
  }
  expect(thrown, "the typed question threw nothing on the page").toEqual([]);
  await test_.context.close();
});
