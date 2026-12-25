import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTestD1 } from "./helpers/d1";
import { setD1ForTests, setWorkersAiForTests } from "@/lib/d1/binding";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { D1RuntimeStore } from "@/services/runtime/d1RuntimeStore";
import { createInProcessRateLimiter, resetGateAttemptsForTests, setGateLimiterForTests } from "@/services/access/gateAttemptLimiter";
import { UNCHECKED_GAP_MS } from "@/services/events/requestEventAdmission";
import { declineEventRequest, listEventRequests } from "@/services/event-intake/eventRequestPipeline";
import { listClientRecords, listEventRecords } from "@/services/events/eventRepository";
import { listContacts, upsertContactFromProfile } from "@/services/attendees/contactsService";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { listEventAsks, OPEN_VISITOR_ASKS_PER_EVENT } from "@/services/miles/concierge";
import { siteCheckRun } from "@/lib/forms/siteCheckMark";
import { sha256Hex } from "@/lib/security/portableCrypto";
import { isSiteCheck, SITE_CHECK_REASON, SPAM_REASON } from "@/types/eventRequest";

/**
 * The deploy script sends one TEST through each live form after every deploy. It marks its own
 * submission (the `siteCheck` field), and the site stores that row already put away, so the owner's
 * lists show only people. The mark proves nothing, so these treat every sender as lying: it must
 * skip no limit, give the same answer, and never reach a row that was already there.
 *
 * Real actions, real D1 store and records; the mailer, the model, the audit log and Next's request
 * plumbing are stood in for.
 */

class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(`redirect:${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectSignal(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "cf-connecting-ip": "198.51.100.1" }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("@/lib/auth/operatorRequestGuard", () => ({ requireOperatorAccessForRequest: async () => ({ ok: true, actorRole: "platform_owner" }) }));
type Mail = { subject: string; text?: string };
const sendEmail = vi.fn<(message: Mail) => Promise<unknown>>(async () => ({ id: "e1", provider: "resend", status: "sent" }));
vi.mock("@/services/email/emailService", () => ({ sendEmail: (message: Mail) => sendEmail(message) }));
vi.mock("@/services/audit/createAuditLog", () => ({ createAuditLog: async () => ({}) }));

let verdict = "real";
const EVENT = "event-summit";
const RUN = "deploy-2026-12-24-ab12";

function data(fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}
const requestForm = (words: Record<string, string> = {}) => data({ name: "Ada Lovelace", email: "requester@example.com", budgetRange: "25k_50k", company: "Analytical Engines", ...words });
const registerForm = (words: Record<string, string> = {}) => data({ eventId: EVENT, slug: EVENT, name: "Ada Lovelace", email: "guest@example.com", company: "Analytical Engines", ...words });
const helpForm = (words: Record<string, string> = {}) => data({ eventId: EVENT, subject: "No sound", topic: "support", message: "The player is quiet.", ...words });

async function redirected(action: (form: FormData) => Promise<unknown>, form: FormData) {
  try {
    await action(form);
  } catch (error) {
    if (error instanceof RedirectSignal) return error.url;
    throw error;
  }
  throw new Error("action returned without redirecting");
}
const submit = async (form: FormData) => redirected((await import("@/lib/actions/requestEventActions")).requestEventProduction, form);
// A registration row's id carries the time, and the clock here is frozen: each sign-up gets its own instant.
const register = async (form: FormData) => {
  vi.setSystemTime(Date.now() + 1);
  return redirected((await import("@/lib/actions/registrationActions")).submitEventRegistration, form);
};
const askForHelp = async (form: FormData) => redirected((await import("@/lib/actions/venueRuntimeActions")).submitHelpRequestAction, form);
const bringBack = async (requestId: string) => redirected((await import("@/lib/actions/eventRequestActions")).bringRequestBackAction, data({ requestId }));
const nextMinute = () => vi.setSystemTime(Date.now() + UNCHECKED_GAP_MS + 1);

const drafts = async () => (await listEventRecords({ includeArchived: true })).filter((event) => event.source === "request");
async function requestsPage() {
  const { EventRequestPipelinePanel } = await import("@/components/requests/EventRequestPipelinePanel");
  const html = renderToStaticMarkup(await EventRequestPipelinePanel({}));
  return { html, listed: Number(/data-request-count="(\d+)"/.exec(html)?.[1]), waiting: Number(/data-waiting="(\d+)"/.exec(html)?.[1]) };
}
const people = async () => getRuntimeStore().listAttendeeProfiles(EVENT, 500);
const profileOf = async (email: string) => getRuntimeStore().getAttendeeProfileByEmailHash(EVENT, await sha256Hex(email));
const registrationRows = async () => (await db.db.prepare("select * from v6_registration_events where event_id = ?").bind(EVENT).all()).results as Array<{ status: string }>;

const ORIGINAL_ENV = { ...process.env };
let db: Awaited<ReturnType<typeof createTestD1>>;
let clientsAtStart = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:00:00.000Z") });
  db = await createTestD1();
  setD1ForTests(db.db);
  setRuntimeStoreForTests(undefined);
  resetGateAttemptsForTests();
  setGateLimiterForTests(createInProcessRateLimiter());
  verdict = "real";
  setWorkersAiForTests({ run: async () => ({ response: { verdict } }) });
  jar.clear();
  delete process.env.TURNSTILE_SECRET_KEY;
  process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "";
  process.env.EMAIL_REPLY_TO = "producers@example.com";
  sendEmail.mockClear();
  clientsAtStart = (await listClientRecords()).length;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
}, 30_000);

afterEach(async () => {
  vi.useRealTimers();
  setD1ForTests(undefined);
  setRuntimeStoreForTests(undefined);
  setGateLimiterForTests("unset");
  setWorkersAiForTests(undefined);
  await db.dispose();
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("an event request its sender marked as a test", () => {
  it("is stored put away: off the list and the count, with an archived draft, no client, and the team still mailed", async () => {
    expect(await submit(requestForm({ siteCheck: RUN }))).toBe("/request-event?status=received");

    const [stored] = await listEventRequests();
    expect(isSiteCheck(stored)).toBe(true);
    expect(stored.declineReason).toContain(RUN);
    const page = await requestsPage();
    expect([page.listed, page.waiting]).toEqual([0, 0]);
    expect(page.html).toContain("1 check hidden");
    expect(page.html).toContain(`request-check-row-${stored.id}`);
    expect(page.html).not.toContain("request-spam-fold");

    const [draft] = await drafts();
    expect(draft.status).toBe("archived");
    expect((await listClientRecords()).length).toBe(clientsAtStart);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].subject).toContain("(marked as a test)");
    expect(sendEmail.mock.calls[0][0].text).toContain("checks hidden");
  });

  it("does not treat a person who writes TEST as a test", async () => {
    await submit(requestForm({ name: "TEST Taylor", company: "Test Kitchen", notes: "test test siteCheck" }));
    const [stored] = await listEventRequests();
    expect(stored.state).toBe("requested");
    const page = await requestsPage();
    expect([page.listed, page.waiting]).toEqual([1, 1]);
    expect(page.html).not.toContain("request-check-fold");
    expect((await drafts())[0].status).toBe("draft");
    expect(sendEmail.mock.calls[0][0].subject).not.toContain("test)");
  });

  it("ignores a mark that is not a plain run id", async () => {
    for (const siteCheck of ["", "yes", "<b>run</b>", "a".repeat(81), "two words here"]) expect(siteCheckRun(data({ siteCheck }))).toBeUndefined();
    await submit(requestForm({ siteCheck: "<b>run</b>" }));
    expect((await listEventRequests())[0].state).toBe("requested");
  });

  it("hides only the sender's own row and skips no limit", async () => {
    await submit(requestForm({ name: "Real Person", email: "person@example.com" }));
    const [person] = await listEventRequests();
    nextMinute();
    const marked = await submit(requestForm({ siteCheck: RUN, email: "person@example.com" }));
    // Straight away again: a marked sender is told to wait, exactly as anybody is.
    const again = await submit(requestForm({ siteCheck: RUN }));
    vi.setSystemTime(Date.now() + 1);
    const unmarkedAgain = await submit(requestForm());

    expect(marked).toBe("/request-event?status=received");
    expect(again).toBe(unmarkedAgain);
    expect(again).not.toBe("/request-event?status=received");
    expect(await listEventRequests()).toHaveLength(2);
    expect((await listEventRequests()).find((row) => row.id === person.id)).toEqual(person);
  });

  it("is not mailed or drafted when the model says it is spam", async () => {
    verdict = "spam";
    await submit(requestForm({ siteCheck: RUN }));
    const [stored] = await listEventRequests();
    expect(isSiteCheck(stored)).toBe(true);
    expect(stored.declineReason).not.toBe(SPAM_REASON);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await drafts()).toHaveLength(0);
  });

  it("can be brought back by the owner, draft and all", async () => {
    await submit(requestForm({ siteCheck: RUN }));
    const [stored] = await listEventRequests();
    nextMinute();
    await bringBack(stored.id);

    expect((await listEventRequests())[0].state).toBe("requested");
    const page = await requestsPage();
    expect([page.listed, page.waiting]).toEqual([1, 1]);
    expect(page.html).not.toContain("request-check-fold");
    const all = await drafts();
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("draft");
  });

  it("never takes a request the owner declined for one, whatever reason was typed", async () => {
    await submit(requestForm());
    const [stored] = await listEventRequests();
    nextMinute();
    expect((await declineEventRequest({ id: stored.id, reason: `${SITE_CHECK_REASON} ${RUN}`, declinedBy: "owner" })).ok).toBe(true);

    expect(isSiteCheck((await listEventRequests())[0])).toBe(false);
    const page = await requestsPage();
    expect(page.listed).toBe(1);
    expect(page.html).not.toContain("request-check-fold");
  });
});

describe("a registration its sender marked as a test", () => {
  it("is stored, answered like any other, and on no list of people", async () => {
    const landed = await register(registerForm({ siteCheck: RUN }));
    expect(landed).toBe(`/venue/${EVENT}/lobby?registered=1`);

    expect((await profileOf("guest@example.com"))?.status).toBe("revoked");
    expect(await people()).toHaveLength(0);
    expect((await listContacts()).map((contact) => contact.email)).not.toContain("guest@example.com");
    expect((await registrationRows()).map((row) => row.status)).toEqual(["cancelled"]);
  });

  it("changes nothing about a person already registered with that address", async () => {
    await register(registerForm());
    const before = await profileOf("guest@example.com");
    expect(await register(registerForm({ siteCheck: RUN }))).toBe(`/venue/${EVENT}/lobby?registered=1`);
    const after = await profileOf("guest@example.com");
    expect(after?.status).toBe("active");
    expect(after?.attendeeId).toBe(before?.attendeeId);
    expect(after?.extraAnswers).toEqual({});
    expect(await people()).toHaveLength(1);
  });

  it("gives way to a person who registers with that address unmarked", async () => {
    await register(registerForm({ siteCheck: RUN }));
    await register(registerForm({ name: "Grace Hopper" }));
    const profile = await profileOf("guest@example.com");
    expect(profile?.status).toBe("active");
    expect(profile?.extraAnswers).toEqual({});
    expect(await people()).toHaveLength(1);
    expect((await listContacts()).map((contact) => contact.email)).toContain("guest@example.com");
  });

  it("is never counted as an event the person attended", async () => {
    await register(registerForm({ siteCheck: RUN }));
    const elsewhere = await registerOrUpdateAttendee({ eventId: "event-elsewhere", name: "Ada Lovelace", email: "guest@example.com", company: "Engines" });
    await upsertContactFromProfile(elsewhere.profile);
    const contact = (await listContacts()).find((row) => row.email === "guest@example.com");
    expect(contact?.eventsAttended).toEqual(["event-elsewhere"]);
  });

  it("stops when it cannot tell whether the address is a person's", async () => {
    // The D1 store is built anew on every call, so the failure goes on the class.
    vi.spyOn(D1RuntimeStore.prototype, "getAttendeeProfileByEmailHash").mockRejectedValue(new Error("D1 is down"));
    const write = vi.spyOn(D1RuntimeStore.prototype, "upsertAttendeeProfile");
    await expect(registerOrUpdateAttendee({ eventId: EVENT, name: "Ada", email: "guest@example.com", company: "Engines", siteCheckRun: RUN })).rejects.toThrow("D1 is down");
    expect(write).not.toHaveBeenCalled();
  });
});

describe("a help request its sender marked as a test", () => {
  it("is stored closed and off the crew's list", async () => {
    expect(await askForHelp(helpForm({ siteCheck: RUN }))).toBe(`/venue/${EVENT}/help?help=sent`);
    expect(await listEventAsks(EVENT)).toHaveLength(0);
    const [stored] = await listEventAsks(EVENT, { withSiteChecks: true });
    expect([stored.status, stored.source]).toEqual(["resolved", "site_check"]);
  });

  it("still counts toward the event's cap on unanswered visitor asks", async () => {
    for (let index = 0; index < OPEN_VISITOR_ASKS_PER_EVENT; index += 1) {
      await getRuntimeStore().appendSupportRequest({ id: `support-check-${index}`, eventId: EVENT, subject: "support: x", status: "resolved", source: "site_check", askerRole: "visitor", createdAt: new Date().toISOString() });
    }
    expect(await askForHelp(helpForm())).toBe(`/venue/${EVENT}/help?help=busy`);
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    resetGateAttemptsForTests();
    setGateLimiterForTests(createInProcessRateLimiter());
    expect(await askForHelp(helpForm())).toBe(`/venue/${EVENT}/help?help=sent`);
    expect(await listEventAsks(EVENT)).toHaveLength(1);
  });
});
