import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1 } from "./helpers/d1";
import { setD1ForTests } from "@/lib/d1/binding";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { D1RuntimeStore } from "@/services/runtime/d1RuntimeStore";
import { createInProcessRateLimiter, resetGateAttemptsForTests, setGateLimiterForTests } from "@/services/access/gateAttemptLimiter";
import { createEventRecord } from "@/services/events/eventRepository";
import { listEventAsks, OPEN_VISITOR_ASKS_PER_EVENT } from "@/services/miles/concierge";

/**
 * The other two public forms a script could fill: the venue help form (it needs no registration and
 * lands on the crew's list) and event registration (a link in a name lands on the People page).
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
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": "198.51.100.7" }), cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
let registeredAs: { attendeeId: string; displayName: string } | undefined;
vi.mock("@/services/attendees/attendeeSessionService", async (original) => ({
  ...(await original<typeof import("@/services/attendees/attendeeSessionService")>()),
  getCurrentAttendeeIdentity: async () => registeredAs,
}));

async function redirected(action: (data: FormData) => Promise<unknown>, data: FormData) {
  try {
    await action(data);
  } catch (error) {
    if (error instanceof RedirectSignal) return error.url;
    throw error;
  }
  throw new Error("action returned without redirecting");
}
const formOf = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const ORIGINAL_ENV = { ...process.env };
let db: Awaited<ReturnType<typeof createTestD1>>;
let eventId = "";

beforeEach(async () => {
  db = await createTestD1();
  setD1ForTests(db.db);
  setRuntimeStoreForTests(undefined);
  resetGateAttemptsForTests();
  setGateLimiterForTests(createInProcessRateLimiter());
  process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "";
  registeredAs = undefined;
  eventId = (await createEventRecord({ name: "Smoke TEST forms", when: "now" }, { kind: "user", id: "test", label: "test", role: "platform_owner" })).id;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
}, 30_000);

afterEach(async () => {
  setD1ForTests(undefined);
  setRuntimeStoreForTests(undefined);
  setGateLimiterForTests("unset");
  vi.restoreAllMocks();
  process.env = { ...ORIGINAL_ENV };
  await db.dispose();
});

const help = async (subject = "I cannot hear the stage", id = eventId) => redirected((await import("@/lib/actions/venueRuntimeActions")).submitHelpRequestAction, formOf({ eventId: id, subject, topic: "audio", message: "Since the break." }));
const asks = async () => (await listEventAsks(eventId)).length;

describe("the help form, from someone who never registered", () => {
  it("is saved and says so", async () => {
    expect(await help()).toBe(`/venue/${eventId}/help?help=sent`);
    expect(await asks()).toBe(1);
  }, 30_000);

  it("is counted a few a minute from one address, then says busy and saves nothing more", async () => {
    let last = "";
    let sent = 0;
    for (let i = 0; i < 60 && !last.endsWith("busy"); i += 1) {
      last = await help();
      if (last.endsWith("sent")) sent += 1;
    }
    expect(last).toBe(`/venue/${eventId}/help?help=busy`);
    expect(sent).toBeLessThan(OPEN_VISITOR_ASKS_PER_EVENT);
    expect(await asks()).toBe(sent);
  }, 60_000);

  it(`stops at ${OPEN_VISITOR_ASKS_PER_EVENT} open asks from visitors to one event, however many addresses`, async () => {
    for (let i = 0; i < OPEN_VISITOR_ASKS_PER_EVENT; i += 1) {
      await getRuntimeStore().appendSupportRequest({ id: `seed-${i}`, eventId, subject: "seed", status: "open", createdAt: new Date().toISOString(), askerRole: "visitor", owner: "host" });
    }
    expect(await help()).toBe(`/venue/${eventId}/help?help=busy`);
    expect(await asks()).toBe(OPEN_VISITOR_ASKS_PER_EVENT);
    registeredAs = { attendeeId: "attendee-1", displayName: "Ada" };
    expect(await help()).toBe(`/venue/${eventId}/help?help=sent`);
  }, 60_000);

  it("never says sent when it could not be saved or checked", async () => {
    expect(await help("Hello", "no-such-event")).toBe("/venue/no-such-event/help?help=failed");
    // The prototype: on D1 every request gets its own store object.
    vi.spyOn(D1RuntimeStore.prototype, "appendSupportRequest").mockRejectedValue(new Error("D1_ERROR: database unavailable"));
    expect(await help()).toBe(`/venue/${eventId}/help?help=failed`);
    registeredAs = { attendeeId: "attendee-1", displayName: "Ada" };
    expect(await help()).toBe(`/venue/${eventId}/help?help=failed`);
    expect(await asks()).toBe(0);
  }, 30_000);
});

describe("event registration", () => {
  for (const [field, value] of [["name", "Win now https://claim.example.com/x"], ["company", "<a href=x>Win</a>"], ["title", "www.example.com/prize"]] as const) {
    it(`refuses a link or markup in ${field} and saves nothing`, async () => {
      const { submitEventRegistration } = await import("@/lib/actions/registrationActions");
      const data = formOf({ eventId, slug: eventId, email: "guest@example.com", name: "Ada", company: "Analytical Engines", title: "Engineer", [field]: value });
      expect(await redirected(submitEventRegistration, data)).toBe(`/events/${eventId}/register?link=${field}`);
      expect(await getRuntimeStore().listAttendeeProfiles(eventId)).toEqual([]);
    }, 30_000);
  }
});
