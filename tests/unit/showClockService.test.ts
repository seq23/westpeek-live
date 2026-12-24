import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The show clock's server side, against a real (file) runtime store: a crew press lands once, a
 * stale or doubled press is refused, the other surfaces' marks follow, and a store that fails
 * ends refused or 503, never "approved" or "idle".
 */

const control = vi.fn<(eventId?: string, action?: string) => Promise<{ ok: true; actorRole: string; crewRole?: string } | { ok: false; error: string }>>();
vi.mock("@/lib/auth/liveControlRequestGuard", () => ({ requireLiveEventControlAccessForRequest: (eventId?: string, action?: string) => control(eventId, action) }));
let workspacePerson: { kind: "user"; id: string; label: string; role: string } | null = null;
vi.mock("@/lib/auth/workspaceActor", () => ({ getWorkspaceActor: async () => workspacePerson }));
const revalidated: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => { revalidated.push(path); } }));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), set: (name: string, value: string) => { jar.set(name, value); } }) }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { GUEST_IDENTITY_COOKIE, registerGuestIdentity } from "@/services/guests/guestIdentityService";
import { getEventShow, showSegmentsFor } from "@/services/run-of-show/eventShow";
import { createEventRecord } from "@/services/events/eventRepository";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { getShowClockSnapshot, MAX_REASON_LENGTH, pressShowClock, readShowLog } from "@/services/run-of-show/showClockService";
import { pressTarget } from "@/services/run-of-show/showTimer";
import { ShowTimerLog } from "@/components/run-of-show/ShowTimerLog";
import { createV5AccessCookie } from "@/lib/auth/productionAccess";
import { getEnv, getV5AccessCookieNames, getV5AccessCookieSecret } from "@/lib/env";
import { pressShowClockAction } from "@/lib/actions/showClockActions";
import { GET as timerGet } from "@/app/api/show/timer/route";

const EVENT = "demo";
const SEGMENTS = showSegmentsFor(EVENT, new Map());
const FIRST = SEGMENTS[0].id;
const SECOND = SEGMENTS[1].id;
const T0 = Date.parse("2026-12-22T15:00:00.000Z");
let store: FileRuntimeStore;
let counter = 0;
const key = () => `press-key-${String(++counter).padStart(4, "0")}`;
const press = (action: string, segmentId: string, at: number, extra: { key?: string; reason?: string } = {}) =>
  pressShowClock({ eventId: EVENT, segmentId, action, key: extra.key ?? key(), reason: extra.reason, actorRole: "show_caller" }, store, at);

beforeEach(() => {
  store = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "show-clock-")), "runtime.json"));
  setRuntimeStoreForTests(store);
  jar.clear();
  revalidated.length = 0;
  control.mockReset();
  control.mockResolvedValue({ ok: false, error: "No crew access." });
});

describe("pressShowClock", () => {
  it("the demo show has at least two segments to run (the tests below depend on it)", () => {
    expect(SEGMENTS.length).toBeGreaterThanOrEqual(2);
  });

  it("start, then a guarded advance, move the clock and write the marks the other screens read", async () => {
    const started = await press("start", FIRST, T0);
    expect(started).toMatchObject({ ok: true, duplicate: false, snapshot: { status: "running", segment: { id: FIRST } } });
    const advanced = await press("advance", FIRST, T0 + 60_000);
    expect(advanced).toMatchObject({ ok: true, snapshot: { status: "running", segment: { id: SECOND }, elapsedMs: 0 } });
    const marks = (await store.listRunOfShowEvents("demo")).map((mark) => `${mark.segmentId}:${mark.action}`);
    expect(marks).toEqual(expect.arrayContaining([`${FIRST}:mark_live`, `${FIRST}:mark_complete`, `${SECOND}:mark_live`]));
  });

  it("a stale advance (the caller saw the first segment, the clock has moved on) is refused and writes nothing", async () => {
    await press("start", FIRST, T0);
    await press("advance", FIRST, T0 + 1000);
    const before = (await store.listShowTimerEvents("demo")).length;
    const stale = await press("advance", FIRST, T0 + 2000);
    expect(stale).toMatchObject({ ok: false, error: expect.stringMatching(/moved on/) });
    expect((await store.listShowTimerEvents("demo")).length).toBe(before);
  });

  it("the same retry key is one press, however many times it arrives", async () => {
    const repeated = key();
    await press("start", FIRST, T0);
    const one = await press("advance", FIRST, T0 + 1000, { key: repeated });
    const two = await press("advance", FIRST, T0 + 1500, { key: repeated });
    expect(one).toMatchObject({ ok: true, duplicate: false });
    expect(two).toMatchObject({ ok: true, duplicate: true, snapshot: { segment: { id: SECOND } } });
    const advances = (await store.listShowTimerEvents("demo")).filter((row) => row.action === "advance");
    expect(advances).toHaveLength(1);
  });

  it("refuses an unknown action, a bad key, an unknown segment, an advance before the start and a missing event", async () => {
    expect(await press("explode", FIRST, T0)).toMatchObject({ ok: false, error: expect.stringMatching(/not a show clock action/) });
    expect(await press("start", FIRST, T0, { key: "short" })).toMatchObject({ ok: false, error: expect.stringMatching(/valid key/) });
    expect(await press("start", FIRST, T0, { key: "UPPER-CASE-KEY-1" })).toMatchObject({ ok: false });
    expect(await press("start", "ghost", T0)).toMatchObject({ ok: false, error: expect.stringMatching(/not in this show/) });
    expect(await press("advance", FIRST, T0)).toMatchObject({ ok: false, error: expect.stringMatching(/Start the show clock first/) });
    expect(await pressShowClock({ eventId: "", segmentId: FIRST, action: "start", key: key(), actorRole: "crew" }, store, T0)).toMatchObject({ ok: false });
    expect(await store.listShowTimerEvents("demo")).toHaveLength(0);
  });

  it("stores a tidy, capped reason, and a default when none is given", async () => {
    await press("start", FIRST, T0, { reason: `  ${"x ".repeat(400)}  ` });
    await press("pause", FIRST, T0 + 1000);
    const [start, pause] = await store.listShowTimerEvents("demo");
    expect(start.reason.length).toBeLessThanOrEqual(MAX_REASON_LENGTH);
    expect(start.reason.startsWith("x x")).toBe(true);
    expect(pause.reason).toBe("Paused the clock");
  });

  it("writes under the raw event id and reads the demo's two names as one show", async () => {
    await press("start", FIRST, T0);
    expect(await store.listShowTimerEvents("demo")).toHaveLength(1);
    expect(await getShowClockSnapshot("event-summit", T0 + 5000, store)).toMatchObject({ status: "running", segment: { id: FIRST }, elapsedMs: 5000 });
  });

  it("a store that fails to read or write ends in an error and never an approved press", async () => {
    const broken = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "show-clock-")), "runtime.json"));
    broken.listShowTimerEvents = async () => { throw new Error("store down"); };
    await expect(pressShowClock({ eventId: EVENT, segmentId: FIRST, action: "start", key: key(), actorRole: "crew" }, broken, T0)).rejects.toThrow(/store down/);
    await expect(getShowClockSnapshot(EVENT, T0, broken)).rejects.toThrow(/store down/);
    const failingWrite = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "show-clock-")), "runtime.json"));
    failingWrite.appendShowTimerEvent = async () => { throw new Error("write down"); };
    await expect(pressShowClock({ eventId: EVENT, segmentId: FIRST, action: "start", key: key(), actorRole: "crew" }, failingWrite, T0)).rejects.toThrow(/write down/);
    expect(await failingWrite.listShowTimerEvents("demo")).toHaveLength(0);
  });
});

describe("two operators on one show", () => {
  it("operator 1 armed Next on the first segment; operator 2 moves the show; operator 1's Confirm is refused and the show stays on the second segment", async () => {
    expect(SEGMENTS.length).toBeGreaterThanOrEqual(3);
    await press("start", FIRST, T0);
    // Operator 1 sees the first segment on the clock and arms Next.
    const armedOn = (await getShowClockSnapshot(EVENT, T0 + 1000, store)).segment!.id;
    expect(armedOn).toBe(FIRST);
    // Operator 2's phone moves the show from the first to the second segment inside operator 1's 5 s window.
    expect(await press("advance", FIRST, T0 + 2000)).toMatchObject({ ok: true });
    // The newest poll on operator 1's phone now shows the second segment, but Confirm names what was armed.
    const newest = await getShowClockSnapshot(EVENT, T0 + 3000, store);
    expect(newest.segment!.id).toBe(SECOND);
    const target = pressTarget("advance", { segmentId: newest.segment!.id, nextId: newest.next?.id }, armedOn);
    expect(target).toBe(FIRST);
    const confirm = await press("advance", target!, T0 + 4000);
    expect(confirm).toMatchObject({ ok: false, error: expect.stringMatching(/moved on/) });
    // The speaker on the second segment was not skipped.
    expect(await getShowClockSnapshot(EVENT, T0 + 5000, store)).toMatchObject({ status: "running", segment: { id: SECOND } });
    expect((await store.listShowTimerEvents("demo")).filter((row) => row.action === "advance")).toHaveLength(1);
  });
});

describe("the marks the other screens read", () => {
  it("two phones pressing the same advance at once leave one live and one complete mark per segment", async () => {
    await press("start", FIRST, T0);
    // Both phones passed the stale check before either wrote: the server takes both presses (different keys, same segment).
    const [one, two] = await Promise.all([press("advance", FIRST, T0 + 1000), press("advance", FIRST, T0 + 1000)]);
    expect([one.ok, two.ok].filter(Boolean)).toHaveLength(1);
    const marks = (await store.listRunOfShowEvents("demo")).map((mark) => `${mark.segmentId}:${mark.action}`);
    expect(marks.filter((mark) => mark === `${FIRST}:mark_live`)).toHaveLength(1);
    expect(marks.filter((mark) => mark === `${FIRST}:mark_complete`)).toHaveLength(1);
    expect(marks.filter((mark) => mark === `${SECOND}:mark_live`)).toHaveLength(1);
  });

  it("a mark the producer already wrote is not written twice", async () => {
    await store.appendRunOfShowEvent({ id: "ros-by-producer", eventId: "demo", segmentId: FIRST, action: "mark_live", actorRole: "producer", createdAt: new Date(T0 - 1000).toISOString() });
    await press("start", FIRST, T0);
    const live = (await store.listRunOfShowEvents("demo")).filter((mark) => mark.segmentId === FIRST && mark.action === "mark_live");
    expect(live).toHaveLength(1);
  });
});

describe("readShowLog (the after-show view)", () => {
  it("lists every press with time, role, action and reason, and the segments that ran over", async () => {
    await press("start", FIRST, T0, { reason: "Doors open, going live" });
    await press("pause", FIRST, T0 + 60_000, { reason: "Fire alarm test" });
    await press("resume", FIRST, T0 + 120_000);
    const durationMs = SEGMENTS[0].durationMinutes * 60_000;
    await press("advance", FIRST, T0 + 120_000 + durationMs + 90_000, { reason: "Speaker ran long" });
    const log = await readShowLog(EVENT, T0 + 120_000 + durationMs + 100_000, store);
    expect(log.entries.map((entry) => [entry.action, entry.role, entry.reason, entry.applied])).toEqual([
      ["start", "show_caller", "Doors open, going live", true],
      ["pause", "show_caller", "Fire alarm test", true],
      ["resume", "show_caller", "Resumed the clock", true],
      ["advance", "show_caller", "Speaker ran long", true],
    ]);
    expect(log.entries[0]).toMatchObject({ at: new Date(T0).toISOString(), segmentTitle: SEGMENTS[0].title });
    expect(log.overrun).toHaveLength(1);
    expect(log.overrun[0]).toMatchObject({ segmentId: FIRST, overMs: 90_000 + 60_000 });
  });

  it("is empty and says no segment ran over before anything is pressed, and an unreadable store throws (never an empty show)", async () => {
    const empty = await readShowLog(EVENT, T0, store);
    expect(empty).toMatchObject({ entries: [], runs: [], overrun: [] });
    const broken = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "show-clock-")), "runtime.json"));
    broken.listShowTimerEvents = async () => { throw new Error("store down"); };
    await expect(readShowLog(EVENT, T0, broken)).rejects.toThrow(/store down/);
  });

  it("the crew's page says the log could not be read when the store fails, and never shows it as a show with no presses", async () => {
    await press("start", FIRST, T0);
    store.listShowTimerEvents = async () => { throw new Error("store down"); };
    const html = renderToStaticMarkup(await ShowTimerLog({ eventId: EVENT }));
    expect(html).toContain('data-state="unreadable"');
    expect(html).toContain("could not be read just now");
    expect(html).not.toContain("show-log-empty");
    expect(html).not.toContain("show-log-overrun-none");
    expect(html).not.toContain("store down");
  });

  it("the crew's page shows an untouched show as no presses yet, never as unreadable", async () => {
    const html = renderToStaticMarkup(await ShowTimerLog({ eventId: EVENT }));
    expect(html).toContain("show-log-empty");
    expect(html).not.toContain("unreadable");
  });
});

describe("pressShowClockAction (the crew's button)", () => {
  const input = () => ({ eventId: EVENT, segmentId: FIRST, action: "start", key: key() });

  it("is refused without crew, operator or owner access, and writes nothing", async () => {
    expect(await pressShowClockAction(input())).toMatchObject({ ok: false, error: "No crew access." });
    expect(await store.listShowTimerEvents("demo")).toHaveLength(0);
    expect(revalidated).toHaveLength(0);
  });

  it("asks the guard for the run-of-show permission on this event, so a role without it is refused", async () => {
    control.mockResolvedValue({ ok: false, error: "That crew role cannot advance the run of show." });
    expect(await pressShowClockAction(input())).toMatchObject({ ok: false, error: expect.stringMatching(/cannot advance/) });
    expect(control).toHaveBeenCalledWith(EVENT, "advance_run_of_show");
  });

  it("takes a press from a crew role, stamps that role, and refreshes the pages once", async () => {
    control.mockResolvedValue({ ok: true, actorRole: "crew", crewRole: "show_caller" });
    const first = input();
    const result = await pressShowClockAction(first);
    expect(result).toMatchObject({ ok: true, duplicate: false });
    expect((await store.listShowTimerEvents("demo"))[0].actorRole).toBe("show_caller");
    expect(revalidated.length).toBeGreaterThan(0);
    revalidated.length = 0;
    expect(await pressShowClockAction(first)).toMatchObject({ ok: true, duplicate: true });
    expect(revalidated).toHaveLength(0);
  });

  it("says the clock could not be saved when the store fails, never ok", async () => {
    control.mockResolvedValue({ ok: true, actorRole: "crew", crewRole: "show_caller" });
    store.appendShowTimerEvent = async () => { throw new Error("write down"); };
    expect(await pressShowClockAction(input())).toMatchObject({ ok: false, error: expect.stringMatching(/could not be saved/) });
  });
});

describe("GET /api/show/timer", () => {
  const get = (eventId?: string) => timerGet(new Request(`https://example.test/api/show/timer${eventId === undefined ? "" : `?eventId=${eventId}`}`));

  it("is a 400 with no event and a 403 for a sponsor, a VIP or anyone anonymous", async () => {
    expect((await get()).status).toBe(400);
    const refused = await get(EVENT);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ ok: false });
    await registerGuestIdentity({ eventId: EVENT, role: "sponsor", name: "Pat Sponsor" });
    expect((await get(EVENT)).status).toBe(403);
  });

  it("gives the clock to an event's own speaker and to crew, as no-store", async () => {
    await press("start", FIRST, Date.now() - 5000);
    await registerGuestIdentity({ eventId: EVENT, role: "speaker", name: "Ada Lovelace" });
    expect(jar.has(GUEST_IDENTITY_COOKIE)).toBe(true);
    const asSpeaker = await get(EVENT);
    expect(asSpeaker.status).toBe(200);
    expect(asSpeaker.headers.get("cache-control")).toBe("no-store");
    expect(await asSpeaker.json()).toMatchObject({ ok: true, clock: { status: "running", segment: { id: FIRST } } });
    jar.clear();
    control.mockResolvedValue({ ok: true, actorRole: "crew" });
    expect((await get(EVENT)).status).toBe(200);
  });

  it("gives the clock to a signed-in workspace person (producer or admin) and not to a lookup that fails", async () => {
    workspacePerson = { kind: "user", id: "u1", label: "Producer", role: "producer" };
    try {
      expect((await get(EVENT)).status).toBe(200);
    } finally {
      workspacePerson = null;
    }
    expect((await get(EVENT)).status).toBe(403);
  });

  it("gives the clock to a crew-lite special guest of this event only", async () => {
    const env = getEnv();
    const { specialGuestCookieName } = getV5AccessCookieNames(env);
    const guest = async (role: string, eventId: string) => {
      jar.clear();
      jar.set(specialGuestCookieName, await createV5AccessCookie({ kind: "special_guest", role, eventId, issuedAt: Date.now(), expiresAt: Date.now() + 60_000 } as never, getV5AccessCookieSecret(env)));
    };
    await guest("crew_lite", "event-summit");
    expect((await get(EVENT)).status).toBe(200);
    await guest("crew_lite", "another-event");
    expect((await get(EVENT)).status).toBe(403);
    await guest("client", "demo");
    expect((await get(EVENT)).status).toBe(403);
    await guest("vip", "demo");
    expect((await get(EVENT)).status).toBe(403);
  });

  it("a speaker of another event gets nothing", async () => {
    await registerGuestIdentity({ eventId: "another-event", role: "speaker", name: "Grace Hopper" });
    expect((await get(EVENT)).status).toBe(403);
  });

  it("is a 503 when the store cannot be read, never an idle clock", async () => {
    control.mockResolvedValue({ ok: true, actorRole: "crew" });
    store.listShowTimerEvents = async () => { throw new Error("store down"); };
    const down = await get(EVENT);
    expect(down.status).toBe(503);
    expect(await down.json()).toMatchObject({ ok: false });
  });
});

describe("a server instance that has not read the event yet", () => {
  // Cloudflare starts instances with an empty memory: the poll is often the first thing one serves.
  const coldEvent = async () => {
    const event = await createEventRecord({ name: "Smoke TEST cold clock", when: "later" }, { kind: "owner", id: "owner", label: "Owner", role: "owner" });
    resetOverlayForTests();
    return event.id;
  };

  it("the clock still finds the event's segments, so a green room never says there are none", async () => {
    const id = await coldEvent();
    const snapshot = await getShowClockSnapshot(id, T0, store);
    expect(snapshot.total).toBe(1);
    expect(snapshot.next?.title).toBe("Main stage");
  });

  it("the run of show still finds them too", async () => {
    const id = await coldEvent();
    expect((await getEventShow(id, T0)).segments).toHaveLength(1);
  });
});
