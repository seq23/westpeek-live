import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1 } from "./helpers/d1";
import { setD1ForTests, setWorkersAiForTests } from "@/lib/d1/binding";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { createInProcessRateLimiter, resetGateAttemptsForTests, setGateLimiterForTests } from "@/services/access/gateAttemptLimiter";
import { UNCHECKED_GAP_MS } from "@/services/events/requestEventAdmission";
import { listEventRequests } from "@/services/event-intake/eventRequestPipeline";
import { listClientRecords, listEventRecords } from "@/services/events/eventRepository";
import { holdsLinkOrMarkup } from "@/lib/forms/linkFreeField";
import { SPAM_REASON } from "@/types/eventRequest";

/**
 * The scam that used /request-event (November and December 2026): its words and a web link in the
 * NAME field, random letters everywhere else, pairs a few seconds apart, no bot check. These run the
 * real action, the real D1 store and the real event and client records; only the mailer, the model,
 * the audit log and Next's request plumbing are stood in for. The address is example.com, never the
 * real one.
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
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": "198.51.100.1" }) }));
vi.mock("@/lib/auth/operatorRequestGuard", () => ({ requireOperatorAccessForRequest: async () => ({ ok: true, actorRole: "platform_owner" }) }));
const sendEmail = vi.fn<(message: { subject: string }) => Promise<unknown>>(async () => ({ id: "e1", provider: "resend", status: "sent" }));
vi.mock("@/services/email/emailService", () => ({ sendEmail: (message: { subject: string }) => sendEmail(message) }));
vi.mock("@/services/audit/createAuditLog", () => ({ createAuditLog: async () => ({}) }));

/** The free model, as the Worker's AI binding answers. */
let modelAnswer: () => Promise<unknown>;
const run = vi.fn<(model: string, input: { messages: { role: string; content: string }[] }) => Promise<unknown>>(async () => modelAnswer());
const says = (verdict: string) => async () => ({ response: { verdict } });

const SCAM = {
  name: "You have 1.3 BTC waiting. Claim it here https://claim.example.com/x9",
  company: "qkzjvw",
  eventType: "hgfdsa",
  notes: "zxcvbnm",
};

type Words = Partial<Record<"name" | "email" | "company" | "eventType" | "notes", string>>;
function form(words: Words = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ name: "Ada Lovelace", email: "requester@example.com", budgetRange: "25k_50k", ...words })) data.set(key, value);
  return data;
}

async function redirected(action: (data: FormData) => Promise<unknown>, data: FormData) {
  try {
    await action(data);
  } catch (error) {
    if (error instanceof RedirectSignal) return error.url;
    throw error;
  }
  throw new Error("action returned without redirecting");
}

const submit = async (data: FormData) => redirected((await import("@/lib/actions/requestEventActions")).requestEventProduction, data);
const bringBack = async (requestId: string) => {
  const data = new FormData();
  data.set("requestId", requestId);
  return redirected((await import("@/lib/actions/eventRequestActions")).bringRequestBackAction, data);
};
const nextMinute = () => vi.setSystemTime(Date.now() + UNCHECKED_GAP_MS + 1);

/** Everything a request can leave behind. */
async function left() {
  const requests = await listEventRequests();
  const events = (await listEventRecords({ includeArchived: true })).filter((event) => event.source === "request");
  const clients = await listClientRecords();
  return { requests, events, clients };
}

const ORIGINAL_ENV = { ...process.env };
let db: Awaited<ReturnType<typeof createTestD1>>;
let clientsAtStart = 0;
const newClients = async () => (await listClientRecords()).length - clientsAtStart;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:00:00.000Z") });
  db = await createTestD1();
  setD1ForTests(db.db);
  setRuntimeStoreForTests(undefined);
  resetGateAttemptsForTests();
  setGateLimiterForTests(createInProcessRateLimiter());
  modelAnswer = says("real");
  run.mockClear();
  setWorkersAiForTests({ run });
  // No secret: the bot check cannot run, which is the unchecked path every one of these takes.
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
  setWorkersAiForTests("unset");
  vi.restoreAllMocks();
  process.env = { ...ORIGINAL_ENV };
  await db.dispose();
});

describe("a link or markup in a short field", () => {
  it("the scam row is refused before anything is written, mailed, drafted or asked of the model", async () => {
    expect(await submit(form(SCAM))).toBe("/request-event?status=link&field=name");
    const { requests, events } = await left();
    expect(requests).toEqual([]);
    expect(events).toEqual([]);
    expect(await newClients()).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  }, 30_000);

  it("names the field: a tag in the company, a link in the kind of event", async () => {
    expect(await submit(form({ company: "<a href=x>Win</a>" }))).toBe("/request-event?status=link&field=company");
    expect(await submit(form({ eventType: "see www.example.com now" }))).toBe("/request-event?status=link&field=eventType");
    expect((await left()).requests).toEqual([]);
  }, 30_000);

  it("a link in the notes is welcome", async () => {
    expect(await submit(form({ notes: "Our last one: https://example.com/summit-2026" }))).toBe("/request-event?status=received");
    expect((await left()).requests).toEqual([expect.objectContaining({ state: "requested", notes: "Our last one: https://example.com/summit-2026" })]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("reads the shape, not the meaning", () => {
    for (const words of ["Ada Lovelace", "J. R. R. Tolkien", "Dr.Who", "St.Louis Demo Day", "Smith & Co.", "Events <3", "Zoë O'Brien-Ng"]) expect(holdsLinkOrMarkup(words, "name"), words).toBe(false);
    for (const words of ["claim.example.com", "http://example.com", "www.example.ru/a", "example.com/win", "ｅｘａｍｐｌｅ．ｃｏｍ", "[url=x]go[/url]", "<b>Ada</b>"]) expect(holdsLinkOrMarkup(words, "name"), words).toBe(true);
    // A company is often called by its address; a path or a scheme is still a link there.
    expect(holdsLinkOrMarkup("Booking.com", "company")).toBe(false);
    expect(holdsLinkOrMarkup("Booking.com/deal", "company")).toBe(true);
  });
});

describe("an unchecked request the model calls spam", () => {
  it("is stored as declined, with no owner email, no draft event and no client", async () => {
    modelAnswer = says("spam");
    expect(await submit(form({ name: "Qwxz Vbnm", company: "lkjhgf", notes: "claim your prize" }))).toBe("/request-event?status=received");
    const { requests, events } = await left();
    expect(requests).toEqual([expect.objectContaining({ state: "declined", declineReason: SPAM_REASON })]);
    expect(events).toEqual([]);
    expect(await newClients()).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
    // The words are sent to the model; the email address is not.
    expect(run.mock.calls[0][1].messages[1].content).toContain("claim your prize");
    expect(JSON.stringify(run.mock.calls[0][1].messages)).not.toContain("requester@example.com");
  }, 30_000);

  it("can be brought back once: it waits for a price again, with its draft, client and email", async () => {
    modelAnswer = says("spam");
    await submit(form({ company: "Analytical Engines" }));
    const [aside] = (await left()).requests;
    expect(await bringBack(aside.id)).toBe("/app/requests?restored=1&draft=1&mail=1");
    const { requests, events } = await left();
    expect(requests).toEqual([expect.objectContaining({ state: "requested" })]);
    expect(events).toHaveLength(1);
    expect(await newClients()).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(await bringBack(aside.id)).toContain("requestError=");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await left()).events).toHaveLength(1);
  }, 30_000);
});

describe("a real person without the bot check is never turned away", () => {
  async function takesTodaysPath(words: Words = { company: "Analytical Engines" }) {
    expect(await submit(form(words))).toBe("/request-event?status=received");
    const { requests, events } = await left();
    expect(requests).toEqual([expect.objectContaining({ state: "requested" })]);
    expect(events).toHaveLength(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  }

  it("an ad-blocker person with ordinary words", async () => takesTodaysPath(), 30_000);

  it("a request in another language", async () => takesTodaysPath({ name: "María Núñez", eventType: "Cumbre anual", notes: "Queremos organizar una cumbre para 300 personas en marzo." }), 30_000);

  const silent: [string, () => Promise<unknown>][] = [
    ["is unsure", says("unsure")],
    ["fails", async () => { throw new Error("3040: capacity exceeded"); }],
    ["answers with something unreadable", async () => ({ response: "I think it is spam" })],
    ["answers with nothing", async () => ({})],
    ["answers outside the list", says("SPAM!!")],
  ];
  const subject = () => sendEmail.mock.calls[0][0].subject;

  for (const [how, answer] of silent) {
    it(`the model ${how}: let through, marked not checked`, async () => {
      modelAnswer = answer;
      await takesTodaysPath();
      expect(subject()).toContain("(not checked)");
    }, 30_000);
  }

  it("no AI bound at all: let through, marked not checked, and the stored row shows it", async () => {
    setWorkersAiForTests(undefined);
    await takesTodaysPath();
    expect(subject()).toContain("(not checked)");
    expect((await left()).requests).toEqual([expect.objectContaining({ botCheck: "unchecked", state: "requested" })]);
  }, 30_000);

  it("one the model calls real is not marked as unread by it", async () => {
    modelAnswer = says("real");
    await takesTodaysPath();
    expect(subject()).toContain("(bot check not run)");
    expect(subject()).not.toContain("(not checked)");
  }, 30_000);

  it("a second one inside a minute is told the line is busy; a minute later it goes through", async () => {
    expect(await submit(form())).toBe("/request-event?status=received");
    vi.setSystemTime(Date.now() + 4_000);
    expect(await submit(form())).toBe("/request-event?status=busy");
    expect((await left()).requests).toHaveLength(1);
    nextMinute();
    expect(await submit(form())).toBe("/request-event?status=received");
    expect((await left()).requests).toHaveLength(2);
  }, 30_000);
});
