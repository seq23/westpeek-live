import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Miles's reminder ladder and morning report, through the app's real sender: the Resend provider runs,
 * and only the network call is replaced, so what is read here is the exact request that would leave.
 * Nothing in this file can reach a real inbox.
 */
let workspace: { kind: "owner" | "user" | "operator"; id: string; label: string; role: string } | null = null;
vi.mock("@/lib/auth/workspaceActor", () => ({ getWorkspaceActor: async () => workspace }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { POST as tick } from "@/app/api/miles/tick/route";
import { renderToStaticMarkup } from "react-dom/server";
import { MilesRemindersPanel } from "@/components/miles/MilesRemindersPanel";
import { approveMilesTemplateAction, setMilesRemindersAction, testMilesTemplateAction } from "@/lib/actions/milesActions";
import { getEnv, getV5AccessCookieSecret } from "@/lib/env";
import { recordUnsubscribe } from "@/services/email/emailSuppressionService";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { reportDueAt, timingText } from "@/services/miles/morningReport";
import * as milesEmail from "@/services/miles/milesEmail";
import { HELD_UNSUBSCRIBE_UNREADABLE, isDue, LADDER, runReminders, setRemindersOn } from "@/services/miles/reminders";
import { saveSponsorPackage } from "@/services/miles/sponsorPackage";
import { callCheck, TICK_HEADER, tickPass } from "@/services/miles/tickAuth";
import { fillTemplate, MILES_TEMPLATES, setTemplateApproval, templateHash } from "@/services/miles/templates";
import { MILES_STANDING_LINE } from "@/services/miles/voice";
import type { EventReport } from "@/services/reports/eventReport";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import type { AttendeeProfile } from "@/types/attendeeRegistration";
import type { MilesTemplateId } from "@/types/miles";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";
import type { SpecialGuestRole } from "@/types/specialGuest";

const START = Date.parse("2026-12-25T23:00:00.000Z"); // 6 PM in New York
const at = (minutesBefore: number) => new Date(START - minutesBefore * 60_000);
const MORNING_AFTER = new Date("2026-12-26T13:05:00.000Z"); // 8:05 AM in New York

interface Mail { from: string; to: string; subject: string; html: string; text: string; headers?: Record<string, string> }
let mails: Mail[] = [];
let resendUp = true;
let store: FileRuntimeStore;

const event = (over: Partial<RuntimeEventRecord> = {}): RuntimeEventRecord => ({
  id: "winter-room", slug: "winter-room", name: "Winter Room", format: "stage", eventType: "community_event", status: "published",
  clientName: "West Peek", clientSlug: "west-peek", startAt: new Date(START).toISOString(), endAt: "2026-12-26T00:30:00.000Z", timezone: "America/New_York",
  joinCode: "wpl-winter", accessCodes: { crew: "C-1", speaker: "S-1", sponsor: "P-1", vip: "V-1", client: "L-1" }, registrationEnabled: true, branding: {}, sessions: [],
  source: "runtime", createdBy: "owner", createdByLabel: "Owner", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...over,
});
const guest = (guestId: string, role: SpecialGuestRole, email?: string, eventId = "winter-room") => store.upsertSpecialGuestProfile({ guestId, eventId, role, name: guestId, company: "", title: "", email, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" });
const attendee = (name: string, eventId = "winter-room") => store.upsertAttendeeProfile({ attendeeId: `att-${name}`, eventId, name, email: `${name}@example.com`, emailHash: `hash-${name}`, status: "active", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" } as unknown as AttendeeProfile);
const approve = async (...ids: MilesTemplateId[]) => {
  for (const template of MILES_TEMPLATES.filter((item) => ids.includes(item.id))) await setTemplateApproval({ id: template.id, textHash: await templateHash(template), approved: true, changedBy: "Owner" });
};
const switchOn = (eventId = "winter-room") => setRemindersOn({ eventId, on: true, changedBy: "Owner" });
const team = (...members: Array<[string, string]>) => store.setAgencySettings({ id: "west-peek", agencyName: "West Peek", primaryColor: "#050505", accentColor: "#F05A1A", members: members.map(([name, email]) => ({ name, email, role: "owner" })), updatedBy: "owner", updatedByLabel: "Owner", updatedAt: "2026-12-01T00:00:00.000Z" });
const form = (fields: Record<string, string>) => { const data = new FormData(); for (const [name, value] of Object.entries(fields)) data.set(name, value); return data; };
const to = () => mails.map((mail) => mail.to).sort();

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.stubEnv("RESEND_API_KEY", "re_test_not_a_key");
  vi.stubEnv("EMAIL_FROM", "notifications@events.westpeek.live");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  mails = [];
  resendUp = true;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(String(url)).toBe("https://api.resend.com/emails");
    if (!resendUp) return new Response("down", { status: 503 });
    mails.push(JSON.parse(String(init.body)) as Mail);
    return Response.json({ id: `re_${mails.length}` });
  });
  store = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "miles-reminders-")), "runtime.json"));
  setRuntimeStoreForTests(store);
  resetOverlayForTests();
  workspace = null;
  await store.upsertRuntimeEvent(event());
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("nothing sends without two yeses", () => {
  beforeEach(async () => { await attendee("ada"); });

  it("ships with every wording a draft: the event is on, the time is right, and nothing leaves", async () => {
    await switchOn();
    expect(await runReminders(at(10))).toMatchObject({ sent: 0, failed: 0 });
    expect(mails).toEqual([]);
  });

  it("sends nothing for an event nobody switched on, even with every wording approved", async () => {
    await approve(...MILES_TEMPLATES.map((item) => item.id));
    await runReminders(at(10));
    expect(mails).toEqual([]);
  });

  it("sends with both, once, and stops when either is taken back", async () => {
    await approve("attendee_start");
    await switchOn();
    await runReminders(at(1440));
    await runReminders(at(1435));
    expect(to()).toEqual(["ada@example.com"]);
    await setTemplateApproval({ id: "attendee_start", textHash: "", approved: false, changedBy: "Operator" });
    await runReminders(at(10));
    await approve("attendee_start");
    await setRemindersOn({ eventId: "winter-room", on: false, changedBy: "Operator" });
    await runReminders(at(9));
    expect(mails).toHaveLength(1);
  });

  it("sends only the wording that was approved: another rung that is due stays silent", async () => {
    await store.upsertRuntimeEvent(event({ sessions: [
      { id: "one", title: "Welcome", room: "Main Stage", startAt: new Date(START).toISOString(), endAt: "2026-12-26T00:00:00.000Z", speakerIds: ["early"] },
    ] }));
    await guest("early", "speaker", "early@example.com");
    await approve("attendee_start");
    await switchOn();
    await runReminders(at(15));
    expect(to()).toEqual([]);
    await runReminders(at(10));
    expect(to()).toEqual(["ada@example.com"]);
  });

  it("drops the yes when the words change", async () => {
    await switchOn();
    await store.setMilesApproval({ id: "attendee_start", textHash: "the-hash-of-older-words", approved: true, changedBy: "Owner", changedAt: at(9999).toISOString() });
    await runReminders(at(10));
    expect(mails).toEqual([]);
  });

  it("sends nothing for a draft event", async () => {
    await store.upsertRuntimeEvent(event({ status: "draft" }));
    await approve("attendee_start");
    await switchOn();
    await runReminders(at(10));
    expect(mails).toEqual([]);
  });
});

describe("who may say yes", () => {
  const yes = async (id = "attendee_start") => form({ template: id, approved: "yes", textHash: await templateHash(MILES_TEMPLATES.find((item) => item.id === id)!) });

  it("takes the owner login to approve; an operator or staff cannot, and an operator can stop it", async () => {
    for (const kind of ["operator", "user"] as const) {
      workspace = { kind, id: kind, label: kind, role: "producer" };
      expect((await approveMilesTemplateAction(undefined, await yes())).ok).toBe(false);
    }
    expect(await store.listMilesApprovals()).toEqual([]);
    workspace = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
    expect((await approveMilesTemplateAction(undefined, await yes())).ok).toBe(true);
    expect((await approveMilesTemplateAction(undefined, form({ template: "speaker_call", approved: "yes", textHash: "what-an-old-page-showed" }))).message).toContain("Reload");
    workspace = { kind: "operator", id: "operator", label: "Operator", role: "producer" };
    expect((await approveMilesTemplateAction(undefined, form({ template: "attendee_start", approved: "no" }))).ok).toBe(true);
    expect((await store.listMilesApprovals())[0]).toMatchObject({ approved: false, changedBy: "Operator" });
  });

  it("lets staff switch an event on and an operator only off", async () => {
    workspace = { kind: "operator", id: "operator", label: "Operator", role: "producer" };
    expect((await setMilesRemindersAction(undefined, form({ eventId: "winter-room", on: "yes" }))).ok).toBe(false);
    workspace = { kind: "user", id: "u", label: "Staff", role: "producer" };
    expect((await setMilesRemindersAction(undefined, form({ eventId: "winter-room", on: "yes" }))).ok).toBe(true);
    workspace = { kind: "operator", id: "operator", label: "Operator", role: "producer" };
    expect((await setMilesRemindersAction(undefined, form({ eventId: "winter-room", on: "no" }))).ok).toBe(true);
  });
});

describe("the TEST send", () => {
  it("goes to Sequoia's address on the team list only, says TEST, and ignores any address posted at it", async () => {
    await team(["Sequoia Taylor", "sequoia@example.com"], ["Scooter", "scooter@example.com"]);
    workspace = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
    for (const template of MILES_TEMPLATES) {
      const result = await testMilesTemplateAction(undefined, form({ template: template.id, to: "stranger@example.com", recipient: "stranger@example.com" }));
      expect(result, result.message).toMatchObject({ ok: true });
    }
    expect(mails).toHaveLength(MILES_TEMPLATES.length);
    for (const mail of mails) {
      expect(mail.to).toBe("sequoia@example.com");
      expect(mail.subject).toMatch(/^TEST: /);
      expect(mail.text).toContain("TEST. The facts below are made up.");
    }
  });

  it("sends nowhere with no address for Sequoia, or from an operator", async () => {
    workspace = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
    expect((await testMilesTemplateAction(undefined, form({ template: "speaker_call" }))).ok).toBe(false);
    await team(["Sequoia", "sequoia@example.com"]);
    workspace = { kind: "operator", id: "operator", label: "Operator", role: "producer" };
    expect((await testMilesTemplateAction(undefined, form({ template: "speaker_call" }))).ok).toBe(false);
    expect(mails).toEqual([]);
  });
});

describe("the ladder", () => {
  it("is due from its time until its grace runs out, never before and never late", () => {
    const rung = LADDER.find((item) => item.id === "speaker-15m")!;
    expect([at(16), at(15), at(6), at(5), at(-1)].map((now) => isDue(rung, START, now.getTime()))).toEqual([false, true, true, false, false]);
  });

  it("covers every five-minute check: no rung is shorter than the gap between two", () => {
    for (const rung of LADDER) {
      expect(rung.grace, rung.id).toBeGreaterThan(5);
      expect(rung.before - rung.grace, `${rung.id} never goes after the start`).toBeGreaterThanOrEqual(0);
    }
  });

  it("reminds a speaker before their own segment, and skips the tech check of one who passed it", async () => {
    await store.upsertRuntimeEvent(event({ endAt: "2026-12-26T02:00:00.000Z", sessions: [
      { id: "one", title: "Welcome", room: "Main Stage", startAt: new Date(START).toISOString(), endAt: "2026-12-26T00:00:00.000Z", speakerIds: ["early"] },
      { id: "two", title: "Founder panel", room: "Main Stage", startAt: "2026-12-26T01:00:00.000Z", endAt: "2026-12-26T02:00:00.000Z", speakerIds: ["late"] },
    ] }));
    await guest("early", "speaker", "early@example.com");
    await guest("late", "speaker", "late@example.com");
    await approve("speaker_call", "speaker_tech_check");
    await switchOn();
    await runReminders(at(15));
    expect(to()).toEqual(["early@example.com"]);
    await runReminders(new Date(Date.parse("2026-12-26T01:00:00.000Z") - 15 * 60_000));
    expect(to()).toEqual(["early@example.com", "late@example.com"]);
    expect(mails[1].text).toContain("You're on at 8:00 PM EST today at Winter Room: Founder panel.");
    expect(mails[1].text).toContain("/speaker/events/winter-room/green-room");

    mails = [];
    await store.setEventGuestState({ key: "winter-room:speaker_tech_check:early", eventId: "winter-room", kind: "speaker_tech_check", guestId: "early", state: { status: "ready", score: 100, checks: [], recordedAt: "" }, updatedAt: at(5000).toISOString() });
    await runReminders(at(2700));
    expect(to()).toEqual(["late@example.com"]);
  });

  it("reads a sponsor their own signed package word for word, and holds one with none and says who", async () => {
    await guest("acme", "sponsor", "acme@example.com");
    await guest("nopack", "sponsor", "nopack@example.com");
    await saveSponsorPackage({ eventId: "winter-room", guestId: "acme", text: "logo on the holding slide", updatedBy: "Owner" });
    await approve("sponsor_package");
    await switchOn();
    const check = await runReminders(at(2880));
    expect(to()).toEqual(["acme@example.com"]);
    expect(mails[0].text).toContain("Your signed package says: logo on the holding slide.");
    expect(check.note).toContain("nopack");
    expect((await store.listMilesAlerts(5)).map((alert) => alert.kind)).toEqual(["outage"]);
    await runReminders(at(2875));
    expect(await store.listMilesAlerts(5)).toHaveLength(1);
  });

  it("writes to registered attendees who have not unsubscribed, not to speakers twice, and carries the one-tap unsubscribe", async () => {
    await attendee("ada");
    await attendee("gone");
    await attendee("both");
    await guest("both", "speaker", "both@example.com");
    await recordUnsubscribe({ email: "gone@example.com", source: "one_click" });
    await approve("attendee_start");
    await switchOn();
    await runReminders(at(1440));
    expect(to()).toEqual(["ada@example.com"]);
    expect(mails[0].headers?.["List-Unsubscribe"]).toContain("/unsubscribe?token=");
    expect(mails[0].headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("still calls a speaker who unsubscribed from announcements: this one is about their own slot", async () => {
    await guest("quiet", "speaker", "quiet@example.com");
    await recordUnsubscribe({ email: "quiet@example.com", source: "one_click" });
    await approve("speaker_call");
    await switchOn();
    await runReminders(at(120));
    expect(to()).toEqual(["quiet@example.com"]);
    expect(mails[0].headers).toBeUndefined();
  });

  it("says he is an AI, names himself in full and closes with the standing line, in every email", async () => {
    await team(["Sequoia", "sequoia@example.com"]);
    workspace = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
    for (const template of MILES_TEMPLATES) await testMilesTemplateAction(undefined, form({ template: template.id }));
    for (const mail of mails) {
      expect(mail.from).toBe('"Miles · AI producer at West Peek" <notifications@events.westpeek.live>');
      expect(mail.text).toContain("I'm an AI assistant, not a person.");
      expect(mail.text).toContain(MILES_STANDING_LINE);
      expect(mail.text).not.toMatch(/[{}]/);
    }
  });

  it("refuses to send words with a hole in them", () => {
    expect(() => fillTemplate("Starts at {when}", {})).toThrow("when");
  });
});

describe("when something goes wrong", () => {
  beforeEach(async () => {
    await attendee("ada");
    await approve("attendee_start");
    await switchOn();
  });

  it("an email is claimed by one check only, and claimed again only after a failure, three times at most", async () => {
    const claim = (createdAt: string) => store.claimMilesSend({ id: "send-claim", eventId: "winter-room", rung: LADDER[0].id, createdAt });
    expect(await claim("2026-12-24T00:00:00.000Z")).toBe(true);
    expect(await claim("2026-12-24T00:00:01.000Z")).toBe(false);
    for (const attempts of [1, 2, 3]) {
      await store.settleMilesSend({ id: "send-claim", status: "failed", reason: "503", updatedAt: "2026-12-24T00:01:00.000Z" });
      expect(await claim("2026-12-24T00:02:00.000Z")).toBe(attempts < 3);
    }
    await store.settleMilesSend({ id: "send-claim", status: "sent", updatedAt: "2026-12-24T00:03:00.000Z" });
    expect(await claim("2026-12-24T00:04:00.000Z")).toBe(false);
  });

  it("two checks at once send one email", async () => {
    await Promise.all([runReminders(at(1440)), runReminders(at(1440))]);
    expect(mails).toHaveLength(1);
  });

  it("tries three times, records the reason, and buzzes the phone once", async () => {
    resendUp = false;
    for (const minute of [1440, 1435, 1430, 1425]) await runReminders(at(minute));
    expect(await store.listMilesSends("winter-room")).toMatchObject([{ status: "failed", attempts: 3 }]);
    expect((await store.listMilesSends("winter-room"))[0].reason).toContain("503");
    expect(await store.listMilesAlerts(5)).toHaveLength(1);
    resendUp = true;
    await runReminders(at(1420));
    expect(mails).toEqual([]);
  });

  it("sends on the retry once the email service is back", async () => {
    resendUp = false;
    await runReminders(at(1440));
    resendUp = true;
    expect(await runReminders(at(1435))).toMatchObject({ sent: 1, failed: 0 });
  });

  it("sends to nobody, and says so, when the day's allowance cannot hold everyone", async () => {
    for (let index = 0; index < 101; index += 1) await attendee(`p${index}`);
    const check = await runReminders(at(1440));
    expect(mails).toEqual([]);
    expect(check).toMatchObject({ sent: 0, failed: 102 });
    expect(check.note).toContain("Nothing has been sent");
    expect(await store.listMilesAlerts(5)).toHaveLength(1);
  });

  it("one event that cannot be read does not cost another its reminders", async () => {
    await store.upsertRuntimeEvent(event({ id: "broken", slug: "broken", name: "Broken", joinCode: "wpl-broken" }));
    await switchOn("broken");
    const read = store.listSpecialGuestProfiles.bind(store);
    vi.spyOn(store, "listSpecialGuestProfiles").mockImplementation(async (id, role) => { if (id === "broken") throw new Error("disk gone"); return read(id, role); });
    const check = await runReminders(at(1440));
    expect(to()).toEqual(["ada@example.com"]);
    expect(check.failed).toBe(1);
    expect(check.note).toContain("disk gone");
  });

  it("an unsubscribe list that cannot be read holds every email for the event, says so, and sends to subscribed people only once it reads again", async () => {
    await attendee("bo");
    await recordUnsubscribe({ email: "bo@example.com", source: "one_click" });
    await guest("sp", "speaker", "sp@example.com");
    await approve("speaker_call", "speaker_tech_check");
    const down = vi.spyOn(store, "listEmailUnsubscribes").mockRejectedValue(new Error("D1 timeout"));
    // Only a speaker rung is due here: a sender that never consults the list is held all the same.
    const speakersOnly = await runReminders(at(2880));
    expect(mails).toEqual([]);
    expect(speakersOnly.sent).toBe(0);
    expect(speakersOnly.failed).toBeGreaterThan(0);
    expect(speakersOnly.note).toContain(`Winter Room: ${HELD_UNSUBSCRIBE_UNREADABLE}`);
    // What a crew member reads on the event page.
    const panel = async () => renderToStaticMarkup(await MilesRemindersPanel({ eventId: "winter-room" }));
    expect(await panel()).toContain(`${HELD_UNSUBSCRIBE_UNREADABLE} at the last check, so no email went for this event.`);
    for (const minute of [10, 9]) await runReminders(at(minute));
    expect(mails).toEqual([]);
    expect(await store.listMilesSends("winter-room")).toEqual([]);
    // Three checks across two days buzz the phone twice: once a day, not once a check.
    expect((await store.listMilesAlerts(5)).map((alert) => alert.body)).toEqual([expect.stringContaining(HELD_UNSUBSCRIBE_UNREADABLE), expect.stringContaining(HELD_UNSUBSCRIBE_UNREADABLE)]);
    down.mockRestore();
    expect(await runReminders(at(8))).toMatchObject({ failed: 0 });
    expect(to()).toEqual(["ada@example.com", "sp@example.com"]);
    expect(await panel()).not.toContain("miles-reminders-held");
  });

  it("a send that throws settles its claimed row as failed, so the next check sends it", async () => {
    const throws = vi.spyOn(milesEmail, "sendMilesEmail").mockRejectedValueOnce(new Error("signing secret missing"));
    expect(await runReminders(at(1440))).toMatchObject({ sent: 0, failed: 1 });
    expect(await store.listMilesSends("winter-room")).toMatchObject([{ status: "failed", reason: "signing secret missing" }]);
    throws.mockRestore();
    expect(await runReminders(at(1435))).toMatchObject({ sent: 1, failed: 0 });
  });
});

describe("the morning report", () => {
  it("is due at 8 the next morning in the event's zone, and never within four hours of the end", () => {
    const due = (endAt: string, timezone = "America/New_York") => new Date(reportDueAt({ endAt, timezone })).toISOString();
    expect(due("2026-12-26T00:30:00.000Z")).toBe("2026-12-26T13:00:00.000Z");
    expect(due("2026-12-26T07:00:00.000Z")).toBe("2026-12-26T13:00:00.000Z"); // ended 2 AM
    expect(due("2026-12-26T11:00:00.000Z")).toBe("2026-12-27T13:00:00.000Z"); // ended 6 AM
    expect(due("2026-12-26T00:30:00.000Z", "America/Los_Angeles")).toBe("2026-12-26T16:00:00.000Z");
  });

  it("sends the client their figures and the replay page, and Scooter the recap, once", async () => {
    await store.upsertRuntimeEvent(event({ clientSlug: "acme", clientName: "Acme", status: "ended" }));
    await attendee("ada");
    await guest("lee", "client", "lee@example.com");
    await team(["Scooter", "scooter@example.com"], ["Sequoia", "sequoia@example.com"]);
    await store.appendSupportRequest({ id: "ask-1", eventId: "winter-room", subject: "Legal", message: "Can we reuse the recording?", status: "open", createdAt: at(5).toISOString(), source: "miles", askerRole: "client", askerKey: "lee", askerName: "Lee", topic: "legal" });
    await approve("morning_report");
    await switchOn();
    await runReminders(MORNING_AFTER);
    await runReminders(new Date(MORNING_AFTER.getTime() + 300_000));
    expect(to()).toEqual(["lee@example.com", "scooter@example.com"]);
    const client = mails.find((mail) => mail.to === "lee@example.com")!;
    expect(client.text).toContain("Registered: 1");
    expect(client.text).toContain("No recording is ready to watch yet.");
    expect(client.text).toContain("/venue/winter-room/replay");
    expect(client.text).toContain("/client/acme/events/winter-room/reports");
    expect(client.text).not.toMatch(/waiting for an answer|Show clock/);
    const recap = mails.find((mail) => mail.to === "scooter@example.com")!;
    expect(recap.text).toContain("1 ask still waiting for an answer:\nLee: a legal, press or recording question");
    expect(recap.text).not.toContain("reuse the recording");
    expect(recap.text).toContain("Draft for next time, a copy of this running order. No price in it: Scooter prices it.\n1. ");
    expect(recap.text).not.toMatch(/\$|USD/);
    expect(client.text).not.toContain("Draft for next time");
  });

  it("sends West Peek's own event to Sequoia only: Scooter gets no email about a Room", async () => {
    await attendee("ada");
    await guest("lee", "client", "lee@example.com");
    await team(["Scooter", "scooter@example.com"], ["Sequoia", "sequoia@example.com"]);
    await approve("morning_report");
    await switchOn();
    await runReminders(MORNING_AFTER);
    expect(to()).toEqual(["sequoia@example.com"]);
  });

  // The report reads the show at the real time, so the machine's clock is set too: before the show, during it,
  // and each day of the week after it (27 Dec 2026 is a Sunday).
  const CLOCKS = ["2026-12-25T12:00:00.000Z", "2026-12-25T23:30:00.000Z", ...Array.from({ length: 7 }, (_, day) => new Date(Date.parse("2026-12-27T00:30:00.000Z") + day * 86_400_000).toISOString())];
  it.each(CLOCKS)("sends no report for a show that recorded nothing (machine clock %s)", async (clock) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(clock) });
    try {
      await team(["Sequoia", "sequoia@example.com"]);
      await approve("morning_report");
      await switchOn();
      expect((await runReminders(MORNING_AFTER)).note).toContain("recorded nothing");
      expect(mails).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never calls an unmarked segment on time", () => {
    const report = (...segments: Array<Partial<EventReport["segments"][number]>>) => timingText({ segments } as unknown as EventReport);
    expect(report({ timing: "not_timed" })).toBe("1 segment was not timed.");
    expect(report({ timing: "on_time" }, { timing: "late", title: "Panel", startedLateMinutes: 4, overranMinutes: 2 })).toBe("1 segment ran on time.\nPanel: started 4 min late, ran 2 min over.");
  });
});

describe("the five-minute check's door", () => {
  const knock = (pass?: string) => tick(new Request("https://westpeek.live/api/miles/tick", { method: "POST", headers: pass ? { [TICK_HEADER]: pass } : {} }));

  it("opens to the Worker's signed pass, and to nothing else", async () => {
    const secret = getV5AccessCookieSecret(getEnv());
    expect((await knock()).status).toBe(404);
    expect((await knock(await tickPass("another-secret-of-enough-length-000"))).status).toBe(404);
    expect((await knock(await tickPass(secret, Date.now() - 200_000))).status).toBe(404);
    expect(await store.getMilesCheck()).toBeUndefined();
    const answer = await knock(await tickPass(secret));
    expect(await answer.json()).toEqual({ ok: true, sent: 0, failed: 0 });
    expect((await store.getMilesCheck())?.note).toContain("No wording is approved yet");
  });

  it("is what the Worker's cron knocks on, and a failed check or a missing secret fails the run by name", async () => {
    const env = { V5_ACCESS_COOKIE_SECRET: getV5AccessCookieSecret(getEnv()) };
    const app = { fetch: vi.fn(async (request: Request) => tick(request)) };
    await callCheck(app, env, "ctx");
    expect(app.fetch).toHaveBeenCalledWith(expect.any(Request), env, "ctx");
    expect(await store.getMilesCheck()).toBeDefined();
    vi.spyOn(store, "listMilesApprovals").mockRejectedValue(new Error("down"));
    await expect(callCheck(app, env, "ctx")).rejects.toThrow("MILES_CHECK_FAILED");
    await expect(callCheck(app, {}, "ctx")).rejects.toThrow("SECRET_MISSING");
  });
});
