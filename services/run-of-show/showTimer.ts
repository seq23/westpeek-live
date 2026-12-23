/**
 * The show clock (Miles phase 1, 22 Dec 2026): a countdown per segment, driven by the crew's
 * presses and nothing else. No AI, no schedule guessing.
 *
 * The clock is a REPLAY of the append-only press log (v6_show_timer_events), so it is the same on
 * every device and survives a reconnect: a browser that lost its network keeps counting from the
 * last snapshot it got, and the next snapshot only corrects it.
 *
 * Rules, in order, for each press (an invalid press is skipped, never thrown, so one bad row can
 * never take the clock down):
 *  - start    only while nothing has started, on a segment of this show. Runs from that instant.
 *  - pause    only while the segment on the clock is running.
 *  - resume   only while it is paused.
 *  - advance  only for the segment on the clock (the press names it: a second press for a segment
 *             that has already moved on does nothing). It starts the next segment's clock at
 *             once; on the last segment it ends the show.
 * Time never goes backwards: a press stamped before the one it follows counts from that one.
 */

export type ShowTimerAction = "start" | "pause" | "resume" | "advance";

export interface TimerPress {
  segmentId: string;
  action: ShowTimerAction;
  createdAt: string;
}

export interface TimerSegment {
  id: string;
  title: string;
  durationMinutes: number;
}

export type ShowClockStatus = "idle" | "running" | "paused" | "ended";

/** What the speaker is told, from the calmest to the hardest. */
export type CueLevel = "ok" | "five" | "one" | "wrap" | "out";

export const CUE_LABELS: Record<CueLevel, string> = {
  ok: "On time",
  five: "5 minutes left",
  one: "1 minute left",
  wrap: "Wrap up now",
  out: "Time. Hard out.",
};

export interface ShowClock {
  status: ShowClockStatus;
  segment: { id: string; title: string; durationMs: number; index: number } | null;
  next: { id: string; title: string } | null;
  total: number;
  /** Milliseconds counted so far on the segment on the clock. */
  elapsedMs: number;
  /** durationMs minus elapsedMs. Negative when the segment is running over. */
  remainingMs: number;
  level: CueLevel;
}

const MIN = 60_000;

/**
 * The cue a remaining time earns. A cue is only given when it can still be useful: a 3-minute slot
 * is never told "5 minutes left" the moment it starts.
 */
export function cueLevel(remainingMs: number, durationMs: number): CueLevel {
  if (remainingMs <= 0) return "out";
  if (remainingMs <= 30_000 && durationMs > MIN) return "wrap";
  if (remainingMs <= MIN && durationMs > 2 * MIN) return "one";
  if (remainingMs <= 5 * MIN && durationMs >= 10 * MIN) return "five";
  return "ok";
}

function ms(iso: string) {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : NaN;
}

/** How long one segment actually ran, for the after-show view. `over` is how far past its slot it went. */
export interface SegmentRun {
  segmentId: string;
  title: string;
  plannedMs: number;
  ranMs: number;
  overMs: number;
  /** True while the segment is still on the clock when the log was read. */
  inProgress: boolean;
}

export function replayShowClock(segments: TimerSegment[], presses: TimerPress[], at: number): ShowClock {
  return walk(segments, presses, at).clock;
}

/** Every press, oldest first, with whether the clock took it. A second press for a segment that had already moved on is kept in the log but marked not applied. */
export function replayPressLog<T extends TimerPress>(segments: TimerSegment[], presses: T[], at: number): Array<{ press: T; applied: boolean }> {
  const ordered = [...presses].sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  const { applied } = walk(segments, ordered, at);
  return ordered.map((press) => ({ press, applied: applied.has(press) }));
}

/** The segments that have been on the clock, in order, with how long each really ran. */
export function replaySegmentRuns(segments: TimerSegment[], presses: TimerPress[], at: number): SegmentRun[] {
  return walk(segments, presses, at).runs;
}

function walk(segments: TimerSegment[], presses: TimerPress[], at: number): { clock: ShowClock; runs: SegmentRun[]; applied: Set<TimerPress> } {
  const total = segments.length;
  let status: ShowClockStatus = "idle";
  let index = -1;
  let base = 0; // elapsed ms banked before the current run
  let since = 0; // when the current run began
  let last = -Infinity;
  const runs: SegmentRun[] = [];
  const applied = new Set<TimerPress>();
  const record = (i: number, ranMs: number, inProgress: boolean) => {
    const planned = Math.max(0, segments[i].durationMinutes) * MIN;
    runs.push({ segmentId: segments[i].id, title: segments[i].title, plannedMs: planned, ranMs, overMs: Math.max(0, ranMs - planned), inProgress });
  };
  const ordered = [...presses].sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  for (const press of ordered) {
    const stamp = ms(press.createdAt);
    if (!Number.isFinite(stamp)) continue;
    const when = Math.max(stamp, last);
    const at0 = segments.findIndex((segment) => segment.id === press.segmentId);
    if (press.action === "start") {
      if (status !== "idle" || at0 < 0) continue;
      index = at0; base = 0; since = when; status = "running";
    } else if (index < 0 || status === "ended" || at0 !== index) {
      continue;
    } else if (press.action === "pause") {
      if (status !== "running") continue;
      base += when - since; status = "paused";
    } else if (press.action === "resume") {
      if (status !== "paused") continue;
      since = when; status = "running";
    } else if (press.action === "advance") {
      base += status === "running" ? when - since : 0;
      record(index, base, false);
      if (index + 1 >= total) status = "ended";
      else { index += 1; base = 0; since = when; status = "running"; }
    } else continue;
    last = when;
    applied.add(press);
  }
  const on = index >= 0 ? segments[index] : null;
  if (!on || status === "idle") {
    return { runs, applied, clock: { status: "idle", segment: null, next: segments[0] ? { id: segments[0].id, title: segments[0].title } : null, total, elapsedMs: 0, remainingMs: 0, level: "ok" } };
  }
  const durationMs = Math.max(0, on.durationMinutes) * MIN;
  const elapsedMs = Math.max(0, base + (status === "running" ? Math.max(0, at - since) : 0));
  const remainingMs = durationMs - elapsedMs;
  const nextSegment = status === "ended" ? undefined : segments[index + 1];
  if (status !== "ended") record(index, elapsedMs, true);
  return {
    runs,
    applied,
    clock: {
      status,
      segment: { id: on.id, title: on.title, durationMs, index },
      next: nextSegment ? { id: nextSegment.id, title: nextSegment.title } : null,
      total,
      elapsedMs,
      remainingMs,
      level: status === "ended" ? "ok" : cueLevel(remainingMs, durationMs),
    },
  };
}

/**
 * Which press is allowed now, for the buttons and for the server's refusal. The server asks the
 * same question, so the page never offers a press the server would turn down.
 */
export function pressRefusal(clock: ShowClock, action: ShowTimerAction, segmentId: string, segments: TimerSegment[]): string | null {
  if (!segments.some((segment) => segment.id === segmentId)) return "That segment is not in this show.";
  if (action === "start") return clock.status === "idle" ? null : "The show clock has already started.";
  if (clock.status === "idle") return "Start the show clock first.";
  if (clock.status === "ended") return "The show is over.";
  if (clock.segment?.id !== segmentId) return "The show has moved on. Refresh and look again.";
  if (action === "pause") return clock.status === "running" ? null : "The clock is already paused.";
  if (action === "resume") return clock.status === "paused" ? null : "The clock is already running.";
  return null;
}

/**
 * The segment a press names. The caller names what it SAW, never what the newest poll says, or a
 * Confirm that lands after another phone moved the show would skip a speaker: an advance names the
 * segment that was on the clock when Next was armed (null when nothing was armed: no press).
 */
export function pressTarget(action: ShowTimerAction, seen: { segmentId?: string; nextId?: string }, armedSegmentId: string | null): string | null {
  if (action === "start") return seen.nextId ?? null;
  if (action === "advance") return armedSegmentId;
  return seen.segmentId ?? null;
}

/** An armed Next is only good for the segment it was armed on; once the clock shows another, the arm is void. */
export function armStillValid(armedSegmentId: string | null, clockSegmentId: string | undefined): boolean {
  return armedSegmentId !== null && armedSegmentId === clockSegmentId;
}

/** Plain-text countdown: 4:05, or -0:42 when over. */
export function formatCountdown(remainingMs: number) {
  const over = remainingMs < 0;
  const seconds = Math.ceil(Math.abs(remainingMs) / 1000);
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return over ? `-${text}` : text;
}

/** What the browser counts: the snapshot's remaining time, less what has passed since it arrived. */
export function remainingNow(snapshot: { status: ShowClockStatus; remainingMs: number }, sinceReceivedMs: number) {
  return snapshot.status === "running" ? snapshot.remainingMs - Math.max(0, sinceReceivedMs) : snapshot.remainingMs;
}
