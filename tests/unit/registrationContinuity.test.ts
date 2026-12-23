import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const secretGone = { on: false };
vi.mock("@/lib/env", async (original) => {
  const real = await original<typeof import("@/lib/env")>();
  return { ...real, getV5AccessCookieSecret: (...args: Parameters<typeof real.getV5AccessCookieSecret>) => (secretGone.on ? "" : real.getV5AccessCookieSecret(...args)) };
});
// Every email the return path sends lands here instead of a provider; "failNext" is an outage.
const outbox: Array<{ to: string | string[]; subject: string; text?: string; html: string }> = [];
const mail = { fail: false };
vi.mock("@/services/email/emailService", () => ({
  sendEmail: async (message: { to: string | string[]; subject: string; text?: string; html: string }) => {
    if (mail.fail) throw new Error("provider down");
    outbox.push(message);
    return { id: "m1", provider: "mock", status: "sent" };
  },
}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), set: (name: string, value: string) => { jar.set(name, value); } }) }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { redeemReturnToken, requestReturnLink } from "@/services/attendees/attendeeReturnService";
import { ATTENDEE_SESSION_COOKIE, createAttendeeSession, currentAttendeeMayHoldPrivilege, getAttendeeSessionStanding, getCurrentAttendeeProfile } from "@/services/attendees/attendeeSessionService";
import { DEFAULT_ATTENDEE_SESSION_DAYS, RETURN_HINT_DAYS, clampSessionDays, dayWord, registeredForWords, remainingWords, sessionMaxAgeSeconds } from "@/services/attendees/attendeeSessionPolicy";
import { grantVip, isVip } from "@/services/guests/vipGrantService";
import { resetGateAttemptsForTests, setGateLimiterForTests, GATE_ATTEMPTS_PER_WINDOW } from "@/services/access/gateAttemptLimiter";
import { sha256Hex } from "@/lib/security/portableCrypto";
import type { AttendeeProfile } from "@/types/attendeeRegistration";

/**
 * The owner, from her own show on a phone (17 Sep 2026): "what if i registered already and was out,
 * do i have to register again when i come back, how long does my registration last if i exit? both
 * on mobile and desktop?"
 *
 * The answers this file holds to: the same browser keeps you for the event's configured lifetime; a
 * second device needs the emailed link (a typed email alone restores nothing); an expired session
 * gets the one-field way back instead of a blank form; and nothing privileged travels on an email
 * nobody verified.
 */
const EVENT = "event-continuity";

/** A second device is simply a browser with no cookie; the store is the same. */
function newDevice() {
  jar.clear();
}

/** What submitEventRegistration does: write the profile, then issue this browser its session. */
async function registerHere(email: string, extra: Record<string, unknown> = {}) {
  const result = await registerOrUpdateAttendee({ eventId: EVENT, email, name: "Ada Lovelace", company: "Analytical Engines", title: "Founder", reasonForAttending: "To see the engine run", ...extra });
  await createAttendeeSession(result.profile);
  return result;
}

/** Asks for the link and, when one was mailed, returns the token inside it (what the inbox holds). */
let askClock = Date.now();
async function askForLink(email: string, ip = "203.0.113.9") {
  const before = outbox.length;
  // Each ask is a minute and a second after the last, so the per-inbox allowance is not what these tests are about.
  askClock += 61_000;
  const outcome = await requestReturnLink({ eventId: EVENT, email, ip, now: new Date(askClock) });
  const message = outbox.length > before ? outbox[outbox.length - 1] : undefined;
  const token = message ? decodeURIComponent(/token=([^\s"&]+)/.exec(message.text || "")?.[1] || "") : undefined;
  return { outcome, message, token };
}

/** The whole honest path: ask, read the inbox, open the link on this (new) device. */
async function returnViaLink(email: string) {
  const { token } = await askForLink(email);
  expect(token).toBeTruthy();
  return redeemReturnToken({ token: token! });
}

describe("registration continuity: one browser, the next device, and the way back", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-continuity-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
    resetGateAttemptsForTests();
    jar.clear();
    outbox.length = 0;
    mail.fail = false;
    secretGone.on = false;
    askClock = Date.now();
  });
  afterEach(() => { setRuntimeStoreForTests(undefined); resetGateAttemptsForTests(); fs.rmSync(tempDir, { recursive: true, force: true }); });

  it("the same browser after a restart is still recognised, and is told for how long", async () => {
    await registerHere("ada@example.com");
    // The cookie is all a restarted browser brings back; nothing else is re-sent.
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toContain(`${EVENT}.`);
    expect((await getCurrentAttendeeProfile(EVENT))?.name).toBe("Ada Lovelace");
    const standing = await getAttendeeSessionStanding(EVENT);
    expect(standing.state).toBe("active");
    expect(standing.days).toBe(DEFAULT_ATTENDEE_SESSION_DAYS);
    expect(registeredForWords(standing.days)).toBe("You are registered for this event on this device for the next 14 days.");
  });

  it("a second device restores through the emailed link, with every field the person supplied", async () => {
    const first = await registerHere("ada@example.com", { networkingGoals: "Meet two engineers" });
    newDevice();
    expect(await getCurrentAttendeeProfile(EVENT)).toBeUndefined();

    const { outcome, message } = await askForLink("  ADA@Example.com ");
    expect(outcome).toEqual({ status: "asked" });
    // The link goes to the address on file, nowhere else, and asking alone restored nothing.
    expect(message?.to).toBe("ada@example.com");
    expect(await getCurrentAttendeeProfile(EVENT)).toBeUndefined();
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();

    expect((await returnViaLink("ada@example.com")).status).toBe("restored");
    const profile = await getCurrentAttendeeProfile(EVENT);
    expect(profile?.attendeeId).toBe(first.profile.attendeeId);
    expect(profile).toMatchObject({ name: "Ada Lovelace", company: "Analytical Engines", title: "Founder", reasonForAttending: "To see the engine run", networkingGoals: "Meet two engineers" });
  });

  it("a typed email alone never restores: no link opened, no session, whatever the address", async () => {
    await registerHere("ada@example.com");
    newDevice();
    for (const email of ["ada@example.com", "ADA@EXAMPLE.COM", "stranger@example.com"]) {
      expect(await requestReturnLink({ eventId: EVENT, email, ip: "203.0.113.9" })).toEqual({ status: "asked" });
    }
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
    expect(await getCurrentAttendeeProfile(EVENT)).toBeUndefined();
  });

  it("the link is refused when edited, moved, expired, unsigned, or when the key or the store is gone", async () => {
    const first = await registerHere("ada@example.com");
    newDevice();
    const { token } = await askForLink("ada@example.com");
    const [eventId, attendeeId, exp, mac] = token!.split(".");
    const refused = async (t: string) => (await redeemReturnToken({ token: t })).status;
    // Edited: another person, another event, a later expiry, a cut-off signature.
    expect(await refused(`${eventId}.someone-else.${exp}.${mac}`)).toBe("refused");
    expect(await refused(`other-event.${attendeeId}.${exp}.${mac}`)).toBe("refused");
    expect(await refused(`${eventId}.${attendeeId}.${Number(exp) + 3600}.${mac}`)).toBe("refused");
    expect(await refused(`${eventId}.${attendeeId}.${exp}.${mac.slice(0, -2)}`)).toBe("refused");
    expect(await refused(`${eventId}.${attendeeId}.${exp}.`)).toBe("refused");
    expect(await refused("")).toBe("refused");
    expect(await refused("a.b.c")).toBe("refused");
    // Expired: the same good token, a minute past the fifteen.
    const late = await redeemReturnToken({ token: token!, now: new Date(Date.now() + 17 * 60_000) });
    expect(late).toEqual({ status: "refused", reason: "expired" });
    // No signing key on the server: nothing is mailed and nothing is accepted.
    secretGone.on = true;
    expect(await redeemReturnToken({ token: token! })).toEqual({ status: "refused", reason: "no_secret" });
    const before = outbox.length;
    expect(await requestReturnLink({ eventId: EVENT, email: "ada@example.com", ip: "203.0.113.50" })).toEqual({ status: "asked" });
    expect(outbox.length).toBe(before);
    secretGone.on = false;
    // A token minted for a person who was removed since.
    await getRuntimeStore().upsertAttendeeProfile({ ...first.profile, status: "revoked" });
    expect(await redeemReturnToken({ token: token! })).toEqual({ status: "refused", reason: "no_profile" });
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
  });

  it("a mail outage looks the same to the asker and restores nothing", async () => {
    await registerHere("ada@example.com");
    newDevice();
    mail.fail = true;
    expect(await requestReturnLink({ eventId: EVENT, email: "ada@example.com", ip: "203.0.113.9" })).toEqual({ status: "asked" });
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
    expect(outbox.length).toBe(0);
  });

  it("no privileged state crosses an unverified email: the VIP grant survives, the restored device may not hold it", async () => {
    const first = await registerHere("ada@example.com");
    await grantVip(EVENT, { attendeeId: first.profile.attendeeId, name: "Ada Lovelace", source: "entered_code" });
    expect(await isVip(EVENT, first.profile.attendeeId)).toBe(true);
    // The device that registered here holds it.
    expect(await currentAttendeeMayHoldPrivilege(EVENT)).toBe(true);

    newDevice();
    await returnViaLink("ada@example.com");
    const session = await getRuntimeStore().getAttendeeSession(EVENT, String(jar.get(ATTENDEE_SESSION_COOKIE)).split(".").slice(1).join("."));
    expect(session?.assurance).toBe("email_restored");
    // The grant is untouched (it belongs to the person); this device simply may not act on it.
    expect(await isVip(EVENT, first.profile.attendeeId)).toBe(true);
    expect(await currentAttendeeMayHoldPrivilege(EVENT)).toBe(false);
  });

  it("an unknown email is not told it is unknown: the same answer, nothing mailed, nothing created", async () => {
    await registerHere("ada@example.com");
    newDevice();
    const known = await requestReturnLink({ eventId: EVENT, email: "ada@example.com", ip: "203.0.113.9" });
    const stranger = await requestReturnLink({ eventId: EVENT, email: "Stranger@Example.com", ip: "203.0.113.9" });
    expect(stranger).toEqual(known);
    expect(outbox.map((m) => m.to)).toEqual(["ada@example.com"]);
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
    expect(await getRuntimeStore().getAttendeeProfileByEmailHash(EVENT, await sha256Hex("stranger@example.com"))).toBeUndefined();
    expect(JSON.stringify(stranger)).not.toMatch(/not registered|unknown|no such/i);
  });

  describe("one inbox cannot be flooded with links", () => {
    const T0 = new Date("2026-12-22T12:00:00Z");
    const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
    // A different asking address each time, so the per-address gate is never what stops a send.
    const ask = (seconds: number, n = seconds) => requestReturnLink({ eventId: EVENT, email: "ada@example.com", ip: `198.51.100.${(n % 200) + 1}`, now: at(seconds) });

    it("the second ask inside a minute sends nothing, and answers exactly like the first", async () => {
      await registerHere("ada@example.com");
      newDevice();
      const first = await ask(0);
      const second = await ask(30);
      expect(outbox).toHaveLength(1);
      expect(second).toEqual(first);
      expect(await ask(61)).toEqual(first);
      expect(outbox).toHaveLength(2);
    });

    it("the sixth ask inside an hour sends nothing, the seventh an hour later does", async () => {
      await registerHere("ada@example.com");
      newDevice();
      const answers = [];
      for (let i = 0; i < 6; i += 1) answers.push(await ask(i * 120));
      expect(outbox).toHaveLength(5);
      expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
      expect(await ask(3700)).toEqual(answers[0]);
      expect(outbox).toHaveLength(6);
    });

    it("another event's inbox and another address have their own allowance", async () => {
      await registerHere("ada@example.com");
      await registerHere("grace@example.com");
      newDevice();
      await ask(0);
      await requestReturnLink({ eventId: EVENT, email: "grace@example.com", ip: "198.51.100.77", now: at(5) });
      expect(outbox.map((m) => m.to)).toEqual(["ada@example.com", "grace@example.com"]);
    });

    it("a missed address is never counted: asking for strangers does not use anyone's allowance", async () => {
      await registerHere("ada@example.com");
      newDevice();
      for (let i = 0; i < 4; i += 1) await requestReturnLink({ eventId: EVENT, email: "nobody@example.com", ip: `198.51.100.${i + 1}`, now: at(i) });
      expect(outbox).toHaveLength(0);
      await ask(10);
      expect(outbox).toHaveLength(1);
    });

    it("with the limiter down, nothing is mailed and the answer is the same neutral one", async () => {
      await registerHere("ada@example.com");
      newDevice();
      const normal = await ask(0);
      outbox.length = 0;
      const down = { limit: async () => { throw new Error("limiter down"); } };
      setGateLimiterForTests(down, down);
      try {
        expect(await ask(300)).toEqual(normal);
        expect(outbox).toHaveLength(0);
      } finally {
        setGateLimiterForTests("unset");
      }
    });

    it("with the allowance record unreadable or unwritable, nothing is mailed", async () => {
      await registerHere("ada@example.com");
      newDevice();
      const store = getRuntimeStore();
      const normal = await ask(0);
      outbox.length = 0;
      const spy = vi.spyOn(store, "setLiveChatRateState").mockRejectedValue(new Error("D1_ERROR"));
      expect(await ask(300)).toEqual(normal);
      spy.mockRestore();
      vi.spyOn(store, "getLiveChatRateState").mockRejectedValue(new Error("D1_ERROR"));
      expect(await ask(600)).toEqual(normal);
      expect(outbox).toHaveLength(0);
      vi.restoreAllMocks();
    });
  });

  it("an expired session gets the way back, not a blank form", async () => {
    const result = await registerHere("ada@example.com");
    const sessionId = String(jar.get(ATTENDEE_SESSION_COOKIE)).split(".").slice(1).join(".");
    const live = await getRuntimeStore().getAttendeeSession(EVENT, sessionId);
    // Time passes. The cookie outlives the session on purpose, which is what makes this state visible.
    await getRuntimeStore().upsertAttendeeSession({ ...live!, expiresAt: new Date(Date.now() - 60_000).toISOString() });
    expect(await getCurrentAttendeeProfile(EVENT)).toBeUndefined();
    const standing = await getAttendeeSessionStanding(EVENT);
    expect(standing.state).toBe("expired");
    expect(standing.name).toBe("Ada Lovelace");
    expect(sessionMaxAgeSeconds(standing.days)).toBe((standing.days + RETURN_HINT_DAYS) * 24 * 60 * 60);
    // And the one field still works from that state.
    const outcome = await returnViaLink("ada@example.com");
    expect(outcome.status).toBe("restored");
    expect((await getCurrentAttendeeProfile(EVENT))?.attendeeId).toBe(result.profile.attendeeId);
  });

  it("the near-expiry warning comes before the expiry, not after", async () => {
    await registerHere("ada@example.com");
    const sessionId = String(jar.get(ATTENDEE_SESSION_COOKIE)).split(".").slice(1).join(".");
    const live = await getRuntimeStore().getAttendeeSession(EVENT, sessionId);
    await getRuntimeStore().upsertAttendeeSession({ ...live!, expiresAt: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString() });
    const standing = await getAttendeeSessionStanding(EVENT);
    expect(standing.state).toBe("expiring");
    expect(remainingWords(standing.msLeft || 0)).toBe("in 9 hours");
  });

  it("the return path cannot be used to enumerate who registered", async () => {
    await registerHere("ada@example.com");
    newDevice();
    const probe = (n: number) => requestReturnLink({ eventId: EVENT, email: `guess${n}@example.com`, ip: "198.51.100.4" });
    for (let i = 0; i < GATE_ATTEMPTS_PER_WINDOW; i += 1) expect((await probe(i)).status).toBe("asked");
    expect((await probe(99)).status).toBe("rate_limited");
    // The limit is blind to whether the next guess would have been right: no link is mailed past it.
    const before = outbox.length;
    expect((await requestReturnLink({ eventId: EVENT, email: "ada@example.com", ip: "198.51.100.4" })).status).toBe("rate_limited");
    expect(outbox.length).toBe(before);
    // Another place is unaffected: the limit is per origin, not a global lockout of the event.
    expect((await returnViaLink("ada@example.com")).status).toBe("restored");
  });

  it("a legacy row with only a hash is matched and healed, exactly as registering heals it", async () => {
    const hash = await sha256Hex("cal@example.com");
    const legacy: AttendeeProfile = { attendeeId: "legacy-cal", eventId: EVENT, emailHash: hash, name: "Cal Legacy", company: "Legacy Co", title: "Producer", socialLinks: [], topicsOfInterest: [], networkingOptIn: true, role: "attendee", status: "active", createdAt: "2026-09-10T10:00:00.000Z", updatedAt: "2026-09-10T10:00:00.000Z" };
    await getRuntimeStore().upsertAttendeeProfile(legacy);
    expect((await getRuntimeStore().getAttendeeProfileByEmailHash(EVENT, hash))?.email).toBeUndefined();

    const outcome = await returnViaLink("Cal@Example.com");
    expect(outcome.status).toBe("restored");
    const healed = await getRuntimeStore().getAttendeeProfileByEmailHash(EVENT, hash);
    expect(healed?.email).toBe("cal@example.com");
    expect(healed?.emailMasked).toBe("ca***@example.com");
    expect((await getCurrentAttendeeProfile(EVENT))?.name).toBe("Cal Legacy");
  });

  it("the lifetime is a named default with a per-event override, and the copy reads the resolved number", async () => {
    expect(clampSessionDays(30)).toBe(30);
    expect(clampSessionDays(0)).toBeUndefined();
    expect(clampSessionDays(9999)).toBeUndefined();
    expect(clampSessionDays("not a number")).toBeUndefined();
    expect(dayWord(1)).toBe("1 day");
    expect(registeredForWords(30)).toContain("the next 30 days");
    // No sentence anywhere may carry the number itself.
    const service = fs.readFileSync(path.join(process.cwd(), "services/attendees/attendeeSessionService.ts"), "utf8");
    expect(service).not.toMatch(/SESSION_DAYS\s*=\s*14/);
  });
});
