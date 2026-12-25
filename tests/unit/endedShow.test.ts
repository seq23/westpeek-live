import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Found by the rehearsal of 24 Dec 2026: the crew ended the show and the client page still said
 * "Live now, on now Main talk, 34:34 left". Ending sets the event's status; the clock and the
 * producer's marks run on. Every screen reads the show through getEventShow and the show clock.
 */

vi.mock("next/navigation", () => ({ usePathname: () => "/app/owner/miles-memory", useRouter: () => ({ refresh: () => undefined }) }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { archiveEventRecord, createEventRecord, restoreEventRecord, setEventStatus } from "@/services/events/eventRepository";
import { getEventShow } from "@/services/run-of-show/eventShow";
import { getShowClockSnapshot, pressShowClock } from "@/services/run-of-show/showClockService";
import { attendeeRunOfShowFromShow } from "@/services/run-of-show/attendeeRunOfShow";
import { computeShowProgress, endedShowProgress, segmentTiming, type ShowMark } from "@/services/run-of-show/showProgress";
import { getEventReport } from "@/services/reports/eventReport";
import { venueGateFor } from "@/services/venue/venueStateGate";
import { WorkspaceNavList } from "@/components/navigation/WorkspaceNavList";
import { LiveRunOfShowDashboard } from "@/components/run-of-show/LiveRunOfShowDashboard";
import type { ShowSegment } from "@/services/run-of-show/eventShow";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";

const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };

const segment = (id: string, title: string, startAt: string, endAt: string): ShowSegment => ({ id, title, startAt, endAt, room: "Main stage", description: "", durationMinutes: 30, speakerIds: [], speakers: [], cueNotes: "", networking: false });
const SEGMENTS = [
  segment("a", "Doors", "2026-09-16T14:00:00.000Z", "2026-09-16T14:30:00.000Z"),
  segment("b", "Main talk", "2026-09-16T14:30:00.000Z", "2026-09-16T15:30:00.000Z"),
  segment("c", "Q&A", "2026-09-16T15:30:00.000Z", "2026-09-16T16:00:00.000Z"),
];
const live: ShowMark[] = [{ segmentId: "b", action: "mark_live", createdAt: "2026-09-16T14:31:00.000Z" }];
const endedAt = Date.parse("2026-09-16T14:50:00.000Z");
const ended = (at: string, marks: ShowMark[] = live) => endedShowProgress(computeShowProgress(SEGMENTS, marks, Date.parse(at)), endedAt, new Set<string>());

describe("the show after the event ended", () => {
  it("has nothing on, nothing next and no delay", () => {
    const show = ended("2026-09-16T14:50:00.000Z");
    expect(show.current).toBeUndefined();
    expect(show.next).toBeUndefined();
    expect(show.delay).toBeUndefined();
    expect(show.finished).toBe(true);
    expect(show.segments.map((run) => run.state)).toEqual(["done", "done", "not_run"]);
  });

  it("says unknown, not done and not missed, for a later part when the show clock cannot be read", () => {
    const show = endedShowProgress(computeShowProgress(SEGMENTS, live, Date.parse("2026-09-16T17:00:00.000Z")), endedAt, undefined);
    expect(show.segments.map((run) => run.state)).toEqual(["done", "done", "unknown"]);
    expect(show.finished).toBe(true);
  });

  it("never turns a segment that did not run into done, however long afterwards", () => {
    const show = ended("2026-09-20T09:00:00.000Z");
    expect(show.segments[2].state).toBe("not_run");
    expect(show.skippedCount).toBe(0);
    expect(show.segments.map(segmentTiming)).toEqual(["not_timed", "on_time", "not_run"]);
    expect(attendeeRunOfShowFromShow(show).segments.map((item) => item.title)).toEqual(["Doors", "Main talk"]);
  });

  it("keeps the producer's own skip as a skip", () => {
    const show = ended("2026-09-16T14:50:00.000Z", [{ segmentId: "c", action: "skip", createdAt: "2026-09-16T14:40:00.000Z" }]);
    expect(segmentTiming(show.segments[2])).toBe("skipped");
  });
});

describe("a real event that the crew ended", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-ended-show-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
  });
  afterEach(() => {
    setRuntimeStoreForTests(undefined);
    resetOverlayForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("closes the venue pages with the ended notice", () => {
    expect(venueGateFor({ status: "ended" })).toBe("ended");
  });

  it("says nothing is on, stops the show clock and refuses to start it", async () => {
    const event = await createEventRecord({ name: `Ended ${Date.now()}`, when: "now" }, owner);
    const before = await getEventShow(event.id);
    expect(before.current).toBeDefined();
    const first = before.current!.segment.id;
    expect((await pressShowClock({ eventId: event.id, segmentId: first, action: "start", key: "press-key-0001", actorRole: "producer" })).ok).toBe(true);
    expect((await getShowClockSnapshot(event.id)).status).toBe("running");

    await setEventStatus(event.id, "ended", owner);
    const after = await getEventShow(event.id);
    expect(after.current).toBeUndefined();
    expect(after.ended).toBe(true);
    const clock = await getShowClockSnapshot(event.id);
    expect(clock.status).toBe("ended");
    expect(clock.next).toBeNull();
    expect(await pressShowClock({ eventId: event.id, segmentId: first, action: "start", key: "press-key-0002", actorRole: "producer" })).toEqual({ ok: false, error: "The show is over." });

    // Taking it live again brings the show back: ending wrote nothing over the clock or the marks.
    await setEventStatus(event.id, "live", owner);
    expect((await getShowClockSnapshot(event.id)).status).toBe("running");
    expect((await getEventShow(event.id)).current).toBeDefined();
  });

  it("counts help requests by who sent them", async () => {
    const event = await createEventRecord({ name: `Help ${Date.now()}`, when: "now" }, owner);
    const roles = [undefined, "speaker", "speaker", "client"] as const;
    for (let index = 0; index < roles.length; index += 1) {
      const askerRole = roles[index];
      await getRuntimeStore().appendSupportRequest({ id: `help-${index}`, eventId: event.id, subject: "TEST", status: "open", createdAt: new Date().toISOString(), askerRole });
    }
    const report = await getEventReport(event.id);
    const figures = JSON.stringify(report);
    expect(figures).toContain("requests for a person's help: 1 from attendees, 2 from speakers, 1 from the client");
    expect(figures).not.toContain("help from attendees");
  });
});

describe("when the show ended", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-ended-at-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    setRuntimeStoreForTests(undefined);
    resetOverlayForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const DAY = 24 * 60 * 60 * 1000;
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
  /** A show starting now with three parts, so every part after the first is due later. */
  const newShow = async () => {
    vi.setSystemTime(new Date("2026-12-23T20:00:00.000Z"));
    const event = await createEventRecord({ name: `Early ${Math.random()}`, when: "now", templateSessions: [{ title: "Welcome", minutes: 30 }, { title: "Main talk", minutes: 30 }, { title: "Questions", minutes: 30 }] }, owner);
    await setEventStatus(event.id, "live", owner);
    const show = await getEventShow(event.id);
    expect(show.segments.length).toBeGreaterThan(1);
    return { id: event.id, first: show.segments[0].segment.id };
  };
  const states = async (id: string) => (await getEventShow(id)).segments.map((run) => run.state);
  const onlyFirstRan = (list: string[]) => ["done", ...list.slice(1).map(() => "not_run")];

  it("stays at the first end through the replay, the archive and a restore", async () => {
    const { id } = await newShow();
    later(60_000);
    await setEventStatus(id, "ended", owner);
    const atEnd = await states(id);
    expect(atEnd).toEqual(onlyFirstRan(atEnd));

    later(DAY);
    await setEventStatus(id, "replay_available", owner);
    expect(await states(id)).toEqual(atEnd);

    later(DAY);
    await archiveEventRecord(id, owner);
    expect(await states(id)).toEqual(atEnd);

    later(DAY);
    await restoreEventRecord(id, owner);
    expect(await states(id)).toEqual(atEnd);
  });

  it("takes the new end after the show is reopened and ended again", async () => {
    const { id } = await newShow();
    later(60_000);
    await setEventStatus(id, "ended", owner);
    await setEventStatus(id, "live", owner);
    expect((await getRuntimeStore().getRuntimeEvent(id))?.endedAt).toBeUndefined();
    later(DAY);
    await setEventStatus(id, "ended", owner);
    const list = await states(id);
    expect(list).toEqual(list.map(() => "done"));
  });

  it("does not guess an end time for an event ended before it was recorded", async () => {
    const { id, first } = await newShow();
    expect((await pressShowClock({ eventId: id, segmentId: first, action: "start", key: "press-key-0003", actorRole: "producer" })).ok).toBe(true);
    await setEventStatus(id, "ended", owner);
    const stored = (await getRuntimeStore().getRuntimeEvent(id))!;
    await getRuntimeStore().upsertRuntimeEvent({ ...stored, endedAt: undefined });
    resetOverlayForTests();
    later(DAY);
    await setEventStatus(id, "replay_available", owner);
    const list = await states(id);
    expect(list).toEqual(onlyFirstRan(list));
  });

  it("says nothing about the parts of an old event with no mark and no press", async () => {
    const { id } = await newShow();
    await setEventStatus(id, "ended", owner);
    const stored = (await getRuntimeStore().getRuntimeEvent(id))!;
    await getRuntimeStore().upsertRuntimeEvent({ ...stored, endedAt: undefined });
    resetOverlayForTests();
    later(DAY);
    await setEventStatus(id, "replay_available", owner);
    const show = await getEventShow(id);
    expect(show.segments.map((run) => run.state)).toEqual(show.segments.map(() => "unknown"));
    expect(attendeeRunOfShowFromShow(show).segments.map((item) => item.state)).toEqual(show.segments.map(() => "planned"));
    const report = await getEventReport(id);
    const figures = report.sections.flatMap((section) => section.figures).map((figure) => figure.id);
    expect(figures).not.toContain("on-time");
    expect(figures).not.toContain("late");
    const markup = renderToStaticMarkup(await LiveRunOfShowDashboard({ eventId: id, show }));
    expect(markup).not.toMatch(/ of \d+ done|Not run|Skipped|by the clock|Following the clock/);
  });
});

describe("the console header on a narrow phone", () => {
  it("lets the menu button wrap its label instead of cutting it", () => {
    const markup = renderToStaticMarkup(createElement(WorkspaceNavList));
    const button = markup.match(/<button[^>]*data-testid="sidebar-menu"[^>]*>/)?.[0] ?? "";
    expect(button).toContain("lg:hidden");
    expect(button).not.toMatch(/truncate|whitespace-nowrap|overflow-hidden|text-ellipsis/);
  });
});
