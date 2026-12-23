import { describe, expect, it } from "vitest";
import { cueLevel, formatCountdown, pressRefusal, remainingNow, replayShowClock, type TimerPress, type TimerSegment } from "@/services/run-of-show/showTimer";

/**
 * The show clock is a replay of the crew's presses. These pin the boundaries a show caller would
 * be hurt by: the exact second a cue fires, a double advance, the last segment, a pause that must
 * not lose time, and a bad row that must not take the clock down.
 */
const SEGMENTS: TimerSegment[] = [
  { id: "a", title: "Welcome", durationMinutes: 10 },
  { id: "b", title: "Keynote", durationMinutes: 20 },
  { id: "c", title: "Close", durationMinutes: 5 },
];
const T0 = Date.parse("2026-12-22T15:00:00.000Z");
const iso = (offsetSeconds: number) => new Date(T0 + offsetSeconds * 1000).toISOString();
const press = (segmentId: string, action: TimerPress["action"], offsetSeconds: number): TimerPress => ({ segmentId, action, createdAt: iso(offsetSeconds) });
const at = (offsetSeconds: number) => T0 + offsetSeconds * 1000;

describe("replayShowClock", () => {
  it("is idle with no presses and names the first segment as next", () => {
    const clock = replayShowClock(SEGMENTS, [], at(0));
    expect(clock).toMatchObject({ status: "idle", segment: null, next: { id: "a" }, total: 3, remainingMs: 0 });
  });

  it("an empty show has no next and does not throw", () => {
    expect(replayShowClock([], [press("a", "start", 0)], at(5))).toMatchObject({ status: "idle", next: null, total: 0 });
  });

  it("counts down from the start press", () => {
    const clock = replayShowClock(SEGMENTS, [press("a", "start", 0)], at(90));
    expect(clock).toMatchObject({ status: "running", segment: { id: "a", index: 0 }, next: { id: "b" }, elapsedMs: 90_000, remainingMs: 510_000 });
  });

  it("a pause stops the clock and a resume carries on without losing or inventing time", () => {
    const presses = [press("a", "start", 0), press("a", "pause", 60), press("a", "resume", 360)];
    expect(replayShowClock(SEGMENTS, presses.slice(0, 2), at(300))).toMatchObject({ status: "paused", elapsedMs: 60_000, remainingMs: 540_000 });
    expect(replayShowClock(SEGMENTS, presses, at(420))).toMatchObject({ status: "running", elapsedMs: 120_000, remainingMs: 480_000 });
  });

  it("goes negative when a segment runs over, and says hard out", () => {
    const clock = replayShowClock(SEGMENTS, [press("a", "start", 0)], at(10 * 60 + 42));
    expect(clock.remainingMs).toBe(-42_000);
    expect(clock.level).toBe("out");
  });

  it("advance starts the next segment's own clock at once", () => {
    const clock = replayShowClock(SEGMENTS, [press("a", "start", 0), press("a", "advance", 400)], at(460));
    expect(clock).toMatchObject({ status: "running", segment: { id: "b", index: 1 }, next: { id: "c" }, elapsedMs: 60_000 });
  });

  it("a second advance for a segment that already moved on does nothing", () => {
    const once = replayShowClock(SEGMENTS, [press("a", "start", 0), press("a", "advance", 400)], at(460));
    const twice = replayShowClock(SEGMENTS, [press("a", "start", 0), press("a", "advance", 400), press("a", "advance", 401)], at(460));
    expect(twice).toEqual(once);
  });

  it("advance on the last segment ends the show, and nothing after it restarts it", () => {
    const presses = [press("a", "start", 0), press("a", "advance", 10), press("b", "advance", 20), press("c", "advance", 30), press("c", "resume", 40), press("a", "start", 50)];
    const clock = replayShowClock(SEGMENTS, presses, at(100));
    expect(clock).toMatchObject({ status: "ended", next: null });
  });

  it("ignores a press for a segment that is not in the show, an unreadable time, and a pause before any start", () => {
    const presses: TimerPress[] = [press("a", "pause", 0), press("ghost", "start", 1), { segmentId: "a", action: "start", createdAt: "not a time" }, press("a", "start", 5)];
    expect(replayShowClock(SEGMENTS, presses, at(65))).toMatchObject({ status: "running", segment: { id: "a" }, elapsedMs: 60_000 });
  });

  it("a pause pressed in the very instant of the start counts no time and never a negative one", () => {
    const clock = replayShowClock(SEGMENTS, [press("a", "start", 100), press("a", "pause", 100)], at(500));
    expect(clock).toMatchObject({ status: "paused", elapsedMs: 0 });
  });

  it("is the same whatever order the rows arrive in", () => {
    const presses = [press("a", "start", 0), press("a", "pause", 60), press("a", "resume", 120)];
    expect(replayShowClock(SEGMENTS, [...presses].reverse(), at(200))).toEqual(replayShowClock(SEGMENTS, presses, at(200)));
  });
});

describe("cueLevel", () => {
  const TEN = 10 * 60_000;
  it("fires each cue on its exact second and not a second early", () => {
    expect(cueLevel(300_001, TEN)).toBe("ok");
    expect(cueLevel(300_000, TEN)).toBe("five");
    expect(cueLevel(60_001, TEN)).toBe("five");
    expect(cueLevel(60_000, TEN)).toBe("one");
    expect(cueLevel(30_001, TEN)).toBe("one");
    expect(cueLevel(30_000, TEN)).toBe("wrap");
    expect(cueLevel(1, TEN)).toBe("wrap");
    expect(cueLevel(0, TEN)).toBe("out");
    expect(cueLevel(-5_000, TEN)).toBe("out");
  });

  it("does not tell a short slot '5 minutes left' the moment it starts", () => {
    expect(cueLevel(3 * 60_000, 3 * 60_000)).toBe("ok");
    expect(cueLevel(60_000, 3 * 60_000)).toBe("one");
    expect(cueLevel(45_000, 60_000)).toBe("ok");
    expect(cueLevel(0, 60_000)).toBe("out");
  });
});

describe("pressRefusal", () => {
  const running = replayShowClock(SEGMENTS, [press("a", "start", 0)], at(10));
  const idle = replayShowClock(SEGMENTS, [], at(10));
  const ended = replayShowClock(SEGMENTS, [press("a", "start", 0), press("a", "advance", 1), press("b", "advance", 2), press("c", "advance", 3)], at(10));

  it("lets the right press through and refuses the wrong one with a sentence", () => {
    expect(pressRefusal(idle, "start", "a", SEGMENTS)).toBeNull();
    expect(pressRefusal(running, "start", "a", SEGMENTS)).toMatch(/already started/);
    expect(pressRefusal(idle, "advance", "a", SEGMENTS)).toMatch(/Start the show clock first/);
    expect(pressRefusal(running, "pause", "a", SEGMENTS)).toBeNull();
    expect(pressRefusal(running, "resume", "a", SEGMENTS)).toMatch(/already running/);
    expect(pressRefusal(running, "advance", "a", SEGMENTS)).toBeNull();
    expect(pressRefusal(ended, "advance", "c", SEGMENTS)).toMatch(/over/);
  });

  it("refuses a stale press (the segment named is not the one on the clock) and an unknown segment", () => {
    expect(pressRefusal(running, "advance", "b", SEGMENTS)).toMatch(/moved on/);
    expect(pressRefusal(running, "advance", "ghost", SEGMENTS)).toMatch(/not in this show/);
  });
});

describe("display helpers", () => {
  it("formats a countdown, and an overrun with a minus", () => {
    expect(formatCountdown(245_000)).toBe("4:05");
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(244_200)).toBe("4:05");
    expect(formatCountdown(-42_000)).toBe("-0:42");
  });

  it("the browser counts down only while running", () => {
    expect(remainingNow({ status: "running", remainingMs: 60_000 }, 15_000)).toBe(45_000);
    expect(remainingNow({ status: "paused", remainingMs: 60_000 }, 15_000)).toBe(60_000);
    expect(remainingNow({ status: "running", remainingMs: 1_000 }, 4_000)).toBe(-3_000);
  });
});
