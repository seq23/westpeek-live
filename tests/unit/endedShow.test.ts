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
import { createEventRecord, setEventStatus } from "@/services/events/eventRepository";
import { getEventShow } from "@/services/run-of-show/eventShow";
import { getShowClockSnapshot, pressShowClock } from "@/services/run-of-show/showClockService";
import { attendeeRunOfShowFromShow } from "@/services/run-of-show/attendeeRunOfShow";
import { computeShowProgress, endedShowProgress, segmentTiming, type ShowMark } from "@/services/run-of-show/showProgress";
import { getEventReport } from "@/services/reports/eventReport";
import { venueGateFor } from "@/services/venue/venueStateGate";
import { WorkspaceNavList } from "@/components/navigation/WorkspaceNavList";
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
const ended = (at: string, marks: ShowMark[] = live) => endedShowProgress(computeShowProgress(SEGMENTS, marks, Date.parse(at)), endedAt);

describe("the show after the event ended", () => {
  it("has nothing on, nothing next and no delay", () => {
    const show = ended("2026-09-16T14:50:00.000Z");
    expect(show.current).toBeUndefined();
    expect(show.next).toBeUndefined();
    expect(show.delay).toBeUndefined();
    expect(show.finished).toBe(true);
    expect(show.segments.map((run) => run.state)).toEqual(["done", "done", "skipped"]);
  });

  it("never turns a segment that did not run into done, however long afterwards", () => {
    const show = ended("2026-09-20T09:00:00.000Z");
    expect(show.segments[2].state).toBe("skipped");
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

describe("the console header on a narrow phone", () => {
  it("lets the menu button wrap its label instead of cutting it", () => {
    const markup = renderToStaticMarkup(createElement(WorkspaceNavList));
    const button = markup.match(/<button[^>]*data-testid="sidebar-menu"[^>]*>/)?.[0] ?? "";
    expect(button).toContain("lg:hidden");
    expect(button).not.toMatch(/truncate|whitespace-nowrap|overflow-hidden|text-ellipsis/);
  });
});
