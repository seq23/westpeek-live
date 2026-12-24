import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The concierge's server side against a real (file) store: each answer comes from this event's rows,
 * each ask lands once with a named owner and a time, nobody reads anybody else's, and a store that
 * fails is never reported as "sent".
 */
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), set: (name: string, value: string) => { jar.set(name, value); } }), headers: async () => new Headers({ "cf-connecting-ip": "10.1.2.3" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
let workspace: { kind: "user" | "operator"; id: string; label: string; role: string } | null = null;
vi.mock("@/lib/auth/workspaceActor", () => ({ getWorkspaceActor: async () => workspace }));
const control = vi.fn<() => Promise<{ ok: true; actorRole: string; crewRole?: string } | { ok: false; error: string }>>();
vi.mock("@/lib/auth/liveControlRequestGuard", () => ({ requireLiveEventControlAccessForRequest: () => control() }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { resetGateAttemptsForTests } from "@/services/access/gateAttemptLimiter";
import { answerAsk, listAsksFor, OPEN_ASKS_PER_ASKER, PRESSES_PER_MINUTE, pressMiles, type MilesAsker } from "@/services/miles/concierge";
import { saveSponsorPackage } from "@/services/miles/sponsorPackage";
import { MILES_VISITOR_COOKIE } from "@/services/miles/asker";
import { addPhone, secondsToPhone, sendAlert, turnOffPhone } from "@/services/miles/alerts";
import { logIncident } from "@/services/incidents/incidentLog";
import { answerAskAction, phoneAlertKeyAction, pressMilesAction, saveSponsorPackageAction, testPhoneAlertAction, turnOffPhoneAlertsAction, turnOnPhoneAlertsAction } from "@/lib/actions/milesActions";
import { GET as asksGet } from "@/app/api/miles/asks/route";
import { POST as shownPost } from "@/app/api/miles/alert-shown/route";
import { GUEST_IDENTITY_COOKIE } from "@/services/guests/guestIdentityService";
import { createV5AccessCookie } from "@/lib/auth/productionAccess";
import { getEnv, getV5AccessCookieNames, getV5AccessCookieSecret } from "@/lib/env";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";
import type { SpecialGuestRole } from "@/types/specialGuest";

const NOW = Date.parse("2026-12-23T15:00:00Z"); // 10 am in New York
const START = "2026-12-25T23:00:00.000Z";
const KEYS = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
let store: FileRuntimeStore;
let counter = 0;
const key = () => `tap-key-${String(++counter).padStart(6, "0")}`;

const event = (over: Partial<RuntimeEventRecord> = {}): RuntimeEventRecord => ({
  id: "winter-room", slug: "winter-room", name: "Winter Room", format: "stage", eventType: "community_event", status: "published",
  clientName: "West Peek", clientSlug: "west-peek", startAt: START, endAt: "2026-12-26T00:30:00.000Z", timezone: "America/New_York",
  joinCode: "wpl-winter", accessCodes: { crew: "C-1", speaker: "S-1", sponsor: "P-1", vip: "V-1", client: "L-1" }, registrationEnabled: true, branding: {},
  sessions: [{ id: "one", title: "Welcome", room: "Main Stage", startAt: START, endAt: "2026-12-25T23:30:00.000Z", host: "Priya" }, { id: "two", title: "Founder panel", room: "Main Stage", startAt: "2026-12-25T23:30:00.000Z", endAt: "2026-12-26T00:30:00.000Z" }],
  source: "runtime", createdBy: "owner", createdByLabel: "Owner", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...over,
});
const DANA: MilesAsker = { role: "sponsor", key: "sponsor-dana", name: "Dana, Acme" };
const tap = (button: string, asker: MilesAsker, extra: { note?: string; topic?: string; key?: string; eventId?: string } = {}, at = NOW) => pressMiles({ eventId: extra.eventId || "winter-room", button, note: extra.note, topic: extra.topic, key: extra.key || key() }, asker, at);
const guest = (guestId: string, role: SpecialGuestRole, eventId = "winter-room") => store.upsertSpecialGuestProfile({ guestId, eventId, role, name: guestId, company: "", title: "", createdAt: START, updatedAt: START });
async function holdGuestCookie(role: SpecialGuestRole, guestId?: string, eventId = "winter-room") {
  const env = getEnv();
  jar.set(getV5AccessCookieNames(env).specialGuestCookieName, await createV5AccessCookie({ kind: "special_guest", role, eventId, issuedAt: Date.now(), expiresAt: Date.now() + 3_600_000 }, getV5AccessCookieSecret(env)));
  if (guestId) jar.set(GUEST_IDENTITY_COOKIE, `${eventId}.${guestId}`);
}
const form = (fields: Record<string, string>) => { const data = new FormData(); for (const [name, value] of Object.entries(fields)) data.set(name, value); return data; };

beforeEach(async () => {
  store = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "miles-")), "runtime.json"));
  setRuntimeStoreForTests(store);
  resetOverlayForTests();
  resetGateAttemptsForTests();
  jar.clear();
  workspace = null;
  control.mockReset();
  control.mockResolvedValue({ ok: false, error: "No crew access." });
  await store.upsertRuntimeEvent(event());
  await store.upsertRuntimeEvent(event({ id: "acme-day", slug: "acme-day", name: "Acme Day", clientName: "Acme", clientSlug: "acme", joinCode: "wpl-acme" }));
});

describe("answers from the event's rows", () => {
  it("says when it starts in the event's own zone, and what is on once it has", async () => {
    expect(await tap("start_time", DANA)).toMatchObject({ ok: true, reply: "Winter Room starts Fri, Dec 25, 6:00 PM EST. That is in about 2 days." });
    expect(await tap("start_time", DANA, {}, Date.parse(START) + 60_000)).toMatchObject({ reply: "Winter Room has started. On now: Welcome. Next: Founder panel." });
    await store.appendRunOfShowEvent({ id: "m1", eventId: "winter-room", segmentId: "one-segment", action: "mark_live", actorRole: "crew", createdAt: START });
    expect(await tap("start_time", DANA, {}, Date.parse("2026-12-25T23:36:00Z"))).toMatchObject({ reply: expect.stringContaining("about 6 minutes behind") });
    await store.upsertRuntimeEvent(event({ status: "ended" }));
    expect(await tap("start_time", DANA)).toMatchObject({ reply: expect.stringContaining("Winter Room is over") });
  });

  it("tells each person how they join", async () => {
    expect(await tap("join", { role: "attendee", key: "a1" })).toMatchObject({ link: { href: "/venue/winter-room/stage" } });
    expect(await tap("join", { role: "visitor", key: "v1" })).toMatchObject({ link: { href: "/events/winter-room/register" } });
    expect(await tap("join", DANA)).toMatchObject({ reply: expect.stringContaining("sponsor portal is this page") });
  });

  it("reads a sponsor their own signed package word for word, and nobody else's", async () => {
    await guest("sponsor-dana", "sponsor");
    await guest("sponsor-lee", "sponsor");
    expect(await saveSponsorPackage({ eventId: "winter-room", guestId: "sponsor-dana", text: "Logo on the holding slide and one on-stage mention", updatedBy: "Owner" })).toEqual({ ok: true });
    expect(await tap("package", DANA)).toMatchObject({ reply: "Your signed package says: Logo on the holding slide and one on-stage mention. That's everything in your signed terms. For anything else, tap Talk to a person." });
    for (const other of [{ role: "sponsor", key: "sponsor-lee" }, { role: "client", key: "sponsor-dana" }, { role: "attendee", key: "sponsor-dana" }] as MilesAsker[]) {
      const answer = await tap("package", other);
      expect(answer.ok && answer.reply).not.toContain("holding slide");
    }
    expect(await tap("package", DANA, { eventId: "acme-day" })).toMatchObject({ reply: expect.stringContaining("I won't guess") });
  });

  it("refuses to store or say a price", async () => {
    await guest("sponsor-dana", "sponsor");
    expect(await saveSponsorPackage({ eventId: "winter-room", guestId: "sponsor-dana", text: "Lead package at $15,000", updatedBy: "Owner" })).toMatchObject({ ok: false });
    // A row that got there some other way is still never read out.
    await store.setEventGuestState({ key: "winter-room:sponsor_package:sponsor-dana", eventId: "winter-room", kind: "sponsor_package", guestId: "sponsor-dana", state: { text: "Lead package at $15,000" }, updatedAt: START });
    expect(await tap("package", DANA)).toMatchObject({ reply: expect.stringContaining("I won't guess") });
  });

  it("reads a client the scope they confirmed on this event, and never an unconfirmed one", async () => {
    const request = { id: "r1", name: "Ann", email: "ann@acme.example", state: "approved" as const, scopeSummary: "One stage, two speakers, a recording", eventId: "acme-day", createdAt: START, updatedAt: START };
    await store.upsertEventRequest(request);
    const client: MilesAsker = { role: "client", key: "client-acme-day" };
    expect(await tap("package", client, { eventId: "acme-day" })).toMatchObject({ reply: expect.stringContaining("I won't guess") });
    await store.upsertEventRequest({ ...request, state: "confirmed" });
    expect(await tap("package", client, { eventId: "acme-day" })).toMatchObject({ reply: expect.stringContaining("One stage, two speakers, a recording.") });
    expect(await tap("package", { role: "client", key: "client-winter-room" })).toMatchObject({ reply: expect.stringContaining("I won't guess") });
  });

  it("logs every button and its exact words", async () => {
    const answer = await tap("start_time", DANA);
    expect(await store.listMilesMessages("winter-room", 10)).toEqual([expect.objectContaining({ button: "start_time", askerRole: "sponsor", askerKey: "sponsor-dana", clientSlug: "west-peek", reply: answer.ok ? answer.reply : "" })]);
  });
});

describe("Talk to a person", () => {
  it("customer 1: a sponsor asks for the logo and five more minutes, two days before a Room", async () => {
    const answer = await tap("person", DANA, { note: "Can our logo be on screen, and can we get 5 extra minutes?" });
    expect(answer).toMatchObject({ ok: true, reply: "I'm an AI assistant. I can't change the run of show or your package, and I can't agree to any terms. I've sent this to Sequoia, who will reply here by 12:00 PM EST on Thu, Dec 24." });
    expect(answer.ok && answer.reply).not.toMatch(/probably|should be fine|let me see/i);
    expect(answer).toMatchObject({ opened: { owner: "sequoia", askerName: "Dana, Acme", message: "Can our logo be on screen, and can we get 5 extra minutes?" } });
  });

  it("customer 2: an attendee types 'are you a real person?' and is told no, whatever they type", async () => {
    for (const note of ["are you a real person?", "u human??", "hello"]) {
      const answer = await tap("person", { role: "attendee", key: `a-${note.length}` }, { note });
      expect(answer).toMatchObject({ ok: true, reply: expect.stringMatching(/^I'm Miles, an AI assistant, not a person/) });
      expect(answer).toMatchObject({ reply: expect.stringContaining("Priya, the event's host") });
    }
  });

  it("the same send twice is one ask, and another person cannot reuse its key", async () => {
    const once = key();
    const first = await tap("person", DANA, { note: "Hi", key: once });
    const second = await tap("person", DANA, { note: "Hi", key: once });
    expect(first).toHaveProperty("opened");
    expect(second).toMatchObject({ ok: true });
    expect(second).not.toHaveProperty("opened");
    expect(await tap("person", { role: "attendee", key: "a1" }, { note: "Hi", key: once })).toMatchObject({ ok: false });
    expect(await store.listSupportRequests("winter-room")).toHaveLength(1);
  });

  it("needs a message, a real button and a real key, and caps open asks and taps", async () => {
    expect(await tap("person", DANA, { note: "   " })).toMatchObject({ ok: false });
    expect(await tap("discount", DANA)).toMatchObject({ ok: false });
    expect(await tap("start_time", DANA, { key: "x" })).toMatchObject({ ok: false });
    expect(await tap("start_time", DANA, { eventId: "no-such-event" })).toMatchObject({ ok: false });
    for (let i = 0; i < OPEN_ASKS_PER_ASKER; i += 1) expect((await tap("person", DANA, { note: `ask ${i}` })).ok).toBe(true);
    expect(await tap("person", DANA, { note: "one more" })).toMatchObject({ ok: false, error: expect.stringContaining("waiting for an answer") });
    const fast: MilesAsker = { role: "attendee", key: "fast" };
    for (let i = 0; i < PRESSES_PER_MINUTE; i += 1) await tap("start_time", fast);
    expect(await tap("start_time", fast)).toMatchObject({ ok: false });
    expect((await tap("start_time", fast, {}, NOW + 61_000)).ok).toBe(true);
  });

  it("a person's answer reaches only the one who asked, once", async () => {
    const answer = await tap("person", DANA, { note: "Five more minutes?" });
    const ticketId = answer.ok ? answer.opened!.id : "";
    expect(await answerAsk({ eventId: "acme-day", ticketId, reply: "Yes", repliedBy: "X" })).toMatchObject({ ok: false });
    expect(await answerAsk({ eventId: "winter-room", ticketId, reply: "We can talk about it.", repliedBy: "Sequoia" })).toEqual({ ok: true });
    expect(await answerAsk({ eventId: "winter-room", ticketId, reply: "Again", repliedBy: "Sequoia" })).toMatchObject({ ok: false, error: "Already answered by Sequoia." });
    expect(await listAsksFor("winter-room", DANA)).toEqual([expect.objectContaining({ reply: "We can talk about it.", repliedBy: "Sequoia" })]);
    expect(await listAsksFor("winter-room", { role: "sponsor", key: "sponsor-lee" })).toEqual([]);
    expect(await listAsksFor("winter-room", { role: "attendee", key: DANA.key })).toEqual([]);
    // Two people pressing at once: the first answer stands and the second is told who gave it.
    const second = await tap("person", DANA, { note: "And the doors?" });
    const press = (reply: string, repliedBy: string) => answerAsk({ eventId: "winter-room", ticketId: second.ok ? second.opened!.id : "", reply, repliedBy });
    expect(await Promise.all([press("At six.", "Sequoia"), press("At seven.", "Scooter")])).toEqual([{ ok: true }, { ok: false, error: "Already answered by Sequoia." }]);
  });

  it("a ticket that cannot be stored is never called sent", async () => {
    store.appendSupportRequest = async () => { throw new Error("store down"); };
    const result = await pressMilesAction({ eventId: "winter-room", surface: "venue", button: "person", note: "help", key: key() });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("email info@westpeek.ventures") });
  });
});

describe("a direct tap on a venue that is not open", () => {
  const tapped = () => pressMilesAction({ eventId: "winter-room", surface: "venue", button: "person", note: "help", key: key() });

  it.each(["draft", "ended", "archived"] as const)("refuses a %s event: nothing saved, nobody rung", async (status) => {
    await store.upsertRuntimeEvent(event({ status }));
    expect(await tapped()).toMatchObject({ ok: false });
    expect(await store.listSupportRequests("winter-room")).toEqual([]);
  });

  it("lets the signed-in team try their own draft venue", async () => {
    await store.upsertRuntimeEvent(event({ status: "draft" }));
    workspace = { kind: "operator", id: "op", label: "Operator", role: "operator" };
    expect(await tapped()).toMatchObject({ ok: true });
    expect(await store.listSupportRequests("winter-room")).toHaveLength(1);
  });
});

describe("who is asking comes from the cookies", () => {
  it("someone unregistered gets a key for this browser, reads back only their own asks, and is counted", async () => {
    expect(await pressMilesAction({ eventId: "winter-room", surface: "venue", button: "person", note: "I can't get in", key: key() })).toMatchObject({ ok: true });
    const mine = await (await asksGet(new Request("http://x/api/miles/asks?eventId=winter-room&surface=venue"))).json();
    expect(mine.asks).toEqual([expect.objectContaining({ message: "I can't get in", answered: false })]);
    expect(JSON.stringify(mine)).not.toContain("visitor-");
    jar.set(MILES_VISITOR_COOKIE, `visitor-${crypto.randomUUID()}`);
    expect((await (await asksGet(new Request("http://x/api/miles/asks?eventId=winter-room&surface=venue"))).json()).asks).toEqual([]);
    let refused = false;
    for (let i = 0; i < 8; i += 1) refused ||= !(await pressMilesAction({ eventId: "winter-room", surface: "venue", button: "start_time", key: key() })).ok;
    expect(refused).toBe(true);
  });

  it("the sponsor and client doors open only for that event's own sponsor or client", async () => {
    const press = (surface: string, eventId = "winter-room") => pressMilesAction({ eventId, surface, button: "start_time", key: key() });
    expect(await press("sponsor")).toMatchObject({ ok: false });
    await guest("sponsor-dana", "sponsor");
    await holdGuestCookie("sponsor");
    expect(await press("sponsor")).toMatchObject({ ok: false }); // the code alone does not say which sponsor
    await holdGuestCookie("sponsor", "sponsor-dana");
    expect(await press("sponsor")).toMatchObject({ ok: true });
    expect(await press("client")).toMatchObject({ ok: false });
    expect(await press("sponsor", "acme-day")).toMatchObject({ ok: false });
    expect(await press("admin")).toMatchObject({ ok: false });
  });

  it("the asks API needs an event and a surface, and says 503 when it cannot read", async () => {
    expect((await asksGet(new Request("http://x/api/miles/asks"))).status).toBe(400);
    jar.set(MILES_VISITOR_COOKIE, `visitor-${crypto.randomUUID()}`);
    store.listSupportRequests = async () => { throw new Error("store down"); };
    expect((await asksGet(new Request("http://x/api/miles/asks?eventId=winter-room&surface=venue"))).status).toBe(503);
  });

  it("crew answer the host's asks and never a sponsor's; signed out answers nothing", async () => {
    const sponsorAsk = await tap("person", DANA, { note: "Extra minutes?" });
    const hostAsk = await tap("person", { role: "attendee", key: "a1" }, { note: "No sound" });
    const send = (answer: typeof sponsorAsk) => answerAskAction(undefined, form({ eventId: "winter-room", ticketId: answer.ok ? answer.opened!.id : "", reply: "On it" }));
    expect(await send(hostAsk)).toMatchObject({ ok: false });
    control.mockResolvedValue({ ok: true, actorRole: "crew", crewRole: "show_caller" });
    expect(await send(sponsorAsk)).toMatchObject({ ok: false, message: expect.stringContaining("Only the workspace") });
    expect(await send(hostAsk)).toMatchObject({ ok: true });
    workspace = { kind: "user", id: "u1", label: "Sequoia", role: "owner" };
    expect(await send(sponsorAsk)).toMatchObject({ ok: true });
  });

  it("only the workspace saves a package or touches phone alerts", async () => {
    expect(await saveSponsorPackageAction(undefined, form({ eventId: "winter-room", guestId: "sponsor-dana", text: "Logo" }))).toMatchObject({ ok: false });
    expect(await phoneAlertKeyAction()).toMatchObject({ ok: false });
    expect(await turnOnPhoneAlertsAction({ endpoint: "https://fcm.googleapis.com/x", ...KEYS, label: "x" })).toMatchObject({ ok: false });
    expect(await testPhoneAlertAction()).toMatchObject({ ok: false });
    // An operator code cannot open Settings, so it cannot put a client's words on its own phone either.
    workspace = { kind: "operator", id: "operator", label: "Operator", role: "executive_producer" };
    expect(await phoneAlertKeyAction()).toMatchObject({ ok: false });
    expect(await turnOnPhoneAlertsAction({ endpoint: "https://fcm.googleapis.com/x", ...KEYS, label: "x" })).toMatchObject({ ok: false });
    expect(await turnOffPhoneAlertsAction("https://fcm.googleapis.com/x")).toMatchObject({ ok: false });
    expect(await testPhoneAlertAction()).toMatchObject({ ok: false });
    expect(await store.listMilesPhones()).toEqual([]);
    workspace = { kind: "user", id: "u1", label: "Staff", role: "agency_member" };
    expect(await turnOnPhoneAlertsAction({ endpoint: "https://fcm.googleapis.com/x", ...KEYS, label: "x" })).toMatchObject({ ok: true });
  });
});

describe("the phone alert", () => {
  const add = (endpoint = "https://fcm.googleapis.com/fcm/send/one") => addPhone({ endpoint, ...KEYS, label: "iPhone", addedBy: "Owner" });

  it("reaches every phone that is on, records the times, and switches off a phone that is gone", async () => {
    await add();
    await add("https://web.push.apple.com/two");
    const sent: string[] = [];
    const alert = await sendAlert({ kind: "client_ask", eventId: "acme-day", title: "Client ask: Acme Day", body: "Five more minutes?", url: "/app" }, async (phone, payload) => { sent.push(payload); return phone.endpoint.includes("apple") ? { ok: false, gone: true, error: "push service answered 410" } : { ok: true }; });
    expect(alert).toMatchObject({ phones: 2, accepted: 1, sentAt: expect.any(String) });
    expect(JSON.parse(sent[0])).toEqual({ id: alert.id, title: "Client ask: Acme Day", body: "Five more minutes?", url: "/app" });
    expect((await store.listMilesPhones()).map((phone) => Boolean(phone.disabledAt))).toEqual([false, true]);
    expect((await shownPost(new Request("http://x", { method: "POST", body: JSON.stringify({ id: alert.id }) }))).status).toBe(200);
    expect(secondsToPhone((await store.listMilesAlerts(1))[0])).toBeLessThan(60);
  });

  it("says so when no phone is on, and 'shown' needs the alert's own id", async () => {
    expect(await sendAlert({ kind: "test", title: "t", body: "b", url: "/app" })).toMatchObject({ phones: 0, accepted: 0, lastError: "No phone has alerts turned on." });
    expect((await shownPost(new Request("http://x", { method: "POST", body: "{}" }))).status).toBe(400);
    expect((await shownPost(new Request("http://x", { method: "POST", body: JSON.stringify({ id: `alert-${crypto.randomUUID()}` }) }))).status).toBe(404);
  });

  it("refuses an address that is not a push service and a key that is not a key; off means off", async () => {
    expect(await add("https://evil.example/x")).toMatchObject({ ok: false });
    expect(await addPhone({ endpoint: "https://fcm.googleapis.com/x", p256dh: "abc", auth: KEYS.auth, label: "", addedBy: "" })).toMatchObject({ ok: false });
    await add();
    expect(await turnOffPhone("https://fcm.googleapis.com/fcm/send/one")).toBe(true);
    expect(await sendAlert({ kind: "test", title: "t", body: "b", url: "/app" })).toMatchObject({ phones: 0 });
    await add();
    expect((await store.listMilesPhones()).filter((phone) => !phone.disabledAt)).toHaveLength(1);
  });

  it("is raised for a client's ask and a serious open incident, and for nothing else", async () => {
    const kinds = async () => { await new Promise((resolve) => setTimeout(resolve, 30)); return (await store.listMilesAlerts(20)).map((alert) => alert.kind).sort(); };
    await holdGuestCookie("client", undefined, "acme-day");
    expect(await pressMilesAction({ eventId: "acme-day", surface: "client", button: "person", note: "Can we add a panel?", key: key() })).toMatchObject({ ok: true, reply: expect.stringContaining("I've sent this to Scooter") });
    expect(await kinds()).toEqual(["client_ask"]);
    await guest("sponsor-dana", "sponsor");
    await holdGuestCookie("sponsor", "sponsor-dana");
    await pressMilesAction({ eventId: "winter-room", surface: "sponsor", button: "person", note: "Logo?", key: key() }); // a Room sponsor is Sequoia's: no buzz for Scooter
    await logIncident({ eventId: "winter-room", title: "Typo on a slide", severity: "low", reportedBy: "Crew" });
    await logIncident({ eventId: "winter-room", title: "Fixed already", severity: "critical", status: "resolved", reportedBy: "Crew" });
    expect(await kinds()).toEqual(["client_ask"]);
    await logIncident({ eventId: "winter-room", title: "Stage is dark", severity: "critical", reportedBy: "Crew" });
    expect(await kinds()).toEqual(["client_ask", "outage"]);
  });
});
