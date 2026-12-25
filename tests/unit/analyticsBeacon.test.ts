import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInProcessRateLimiter, resetGateAttemptsForTests, setGateLimiterForTests } from "@/services/access/gateAttemptLimiter";

/**
 * #153 review: the analytics write endpoint took any JSON from anyone. It now refuses cross-site and
 * header-less writes, bodies of the wrong shape, callers who are neither an attendee of that event
 * nor a viewer of an open one, and floods; and when it cannot tell, it writes nothing.
 */
const recorded: unknown[] = [];
const state: { session?: { sessionId: string; lastSeenAt?: string }; event?: { id: string; status: string } | "down" } = {};
const cameIn: string[] = [];
vi.mock("@/services/analytics/analyticsEventService", () => ({ recordAnalyticsEvent: async (input: unknown) => { recorded.push(input); return { id: "analytics-1" }; }, recordAttendeeSeen: async (eventId: string, sessionId: string) => { cameIn.push(`${eventId}:${sessionId}`); } }));
vi.mock("@/services/attendees/attendeeSessionService", () => ({ getCurrentAttendeeSession: async () => state.session }));
vi.mock("@/services/events/eventRepository", () => ({ findEventRecord: async () => { if (state.event === "down") throw new Error("D1_ERROR"); return state.event; } }));

const OK_BODY = { eventId: "evt-1", kind: "attendee_joined_lobby" };

async function post(body: unknown, headers: Record<string, string> = {}, raw?: string) {
  const { POST } = await import("@/app/api/analytics/route");
  const text = raw ?? JSON.stringify(body);
  return POST(new Request("https://live.example.test/api/analytics", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "cf-connecting-ip": "203.0.113.9", ...headers }, body: text }));
}

beforeEach(() => {
  recorded.length = 0;
  cameIn.length = 0;
  state.session = { sessionId: "sess-1" };
  state.event = { id: "evt-1", status: "live" };
  resetGateAttemptsForTests();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); resetGateAttemptsForTests(); });

describe("POST /api/analytics", () => {
  it("records a real attendee's beacon", async () => {
    const response = await post({ ...OK_BODY, subjectId: "booth-1", metadata: { replayCount: 3, label: "x" } });
    expect(response.status).toBe(200);
    expect(recorded).toEqual([{ eventId: "evt-1", kind: "attendee_joined_lobby", subjectId: "booth-1", metadata: { replayCount: 3, label: "x" } }]);
  });

  it("counts a registered person as come in on their first venue page, once, and never for a replay", async () => {
    await post(OK_BODY);
    expect(cameIn).toEqual(["evt-1:sess-1"]);
    state.session = { sessionId: "sess-1", lastSeenAt: "2026-12-24T12:00:00Z" };
    await post(OK_BODY);
    state.session = { sessionId: "sess-2" };
    await post({ ...OK_BODY, kind: "replay_watched" });
    expect(cameIn).toEqual(["evt-1:sess-1"]);
  });

  it("counts nobody as come in for a viewer with no registration", async () => {
    state.session = undefined;
    expect((await post(OK_BODY)).status).toBe(200);
    expect(cameIn).toEqual([]);
  });

  it.each([
    ["Sec-Fetch-Site: cross-site", { "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site: same-site (a sibling subdomain)", { "sec-fetch-site": "same-site" }],
    ["a foreign Origin and no fetch metadata", { "sec-fetch-site": "", origin: "https://evil.example" }],
    ["no Origin and no fetch metadata (a bare script)", { "sec-fetch-site": "" }],
  ])("refuses %s and writes nothing", async (_name, headers) => {
    const response = await post(OK_BODY, headers as Record<string, string>);
    expect(response.status).toBe(403);
    expect(recorded).toHaveLength(0);
  });

  it("accepts the site's own Origin when the browser sends no fetch metadata", async () => {
    expect((await post(OK_BODY, { "sec-fetch-site": "", origin: "https://live.example.test" })).status).toBe(200);
  });

  it.each([
    ["a kind the pages never send", { eventId: "evt-1", kind: "registration_submitted" }],
    ["an unknown kind", { eventId: "evt-1", kind: "made_up" }],
    ["no event id", { kind: "attendee_joined_lobby" }],
    ["an event id with odd characters", { eventId: "evt 1/../x", kind: "attendee_joined_lobby" }],
    ["a long subject id", { ...OK_BODY, subjectId: "a".repeat(81) }],
    ["a non-string subject id", { ...OK_BODY, subjectId: { a: 1 } }],
    ["metadata with nested objects", { ...OK_BODY, metadata: { a: { b: 1 } } }],
    ["metadata with six keys", { ...OK_BODY, metadata: { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 } }],
    ["metadata with a long text", { ...OK_BODY, metadata: { a: "x".repeat(101) } }],
    ["metadata as an array", { ...OK_BODY, metadata: [1] }],
    ["a JSON array body", [OK_BODY]],
  ])("refuses %s", async (_name, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(recorded).toHaveLength(0);
  });

  it("refuses unreadable JSON, a body over the cap, and a non-JSON content type", async () => {
    expect((await post(undefined, {}, "{nope")).status).toBe(400);
    expect((await post(undefined, {}, JSON.stringify({ ...OK_BODY, subjectId: "a", metadata: { a: "x".repeat(90) }, pad: "z".repeat(2100) }))).status).toBe(413);
    expect((await post(OK_BODY, { "content-type": "text/plain" })).status).toBe(415);
    expect(recorded).toHaveLength(0);
  });

  it("with no attendee session, writes only for an event that is open right now", async () => {
    state.session = undefined;
    expect((await post(OK_BODY)).status).toBe(200);
    recorded.length = 0;
    state.event = { id: "evt-1", status: "draft" };
    expect((await post(OK_BODY)).status).toBe(403);
    state.event = undefined;
    expect((await post(OK_BODY)).status).toBe(404);
    expect(recorded).toHaveLength(0);
  });

  it("an anonymous replay view on an ended event is recorded, and any other kind on it is still refused", async () => {
    state.session = undefined;
    state.event = { id: "evt-1", status: "replay_available" };
    expect((await post({ eventId: "evt-1", kind: "replay_watched" })).status).toBe(200);
    expect(recorded).toHaveLength(1);
    recorded.length = 0;
    expect((await post({ eventId: "evt-1", kind: "attendee_joined_lobby" })).status).toBe(403);
    expect((await post({ eventId: "evt-1", kind: "networking_joined" })).status).toBe(403);
    expect(recorded).toHaveLength(0);
    state.event = { id: "evt-1", status: "archived" };
    expect((await post({ eventId: "evt-1", kind: "replay_watched" })).status).toBe(403);
  });

  it("when the event store is down for an anonymous caller, writes nothing and says try again", async () => {
    state.session = undefined;
    state.event = "down";
    expect((await post(OK_BODY)).status).toBe(503);
    expect(recorded).toHaveLength(0);
  });

  it("rate-limits one session and refuses when the limiter is down", async () => {
    setGateLimiterForTests(createInProcessRateLimiter(2), createInProcessRateLimiter(20));
    expect((await post(OK_BODY)).status).toBe(200);
    expect((await post(OK_BODY)).status).toBe(200);
    const blocked = await post(OK_BODY);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect(recorded).toHaveLength(2);
    setGateLimiterForTests({ limit: async () => { throw new Error("binding down"); } });
    recorded.length = 0;
    expect((await post(OK_BODY)).status).toBe(503);
    expect(recorded).toHaveLength(0);
  });
});
