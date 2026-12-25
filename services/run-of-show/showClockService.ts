import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { markEventIds, showSegmentsFor, speakerNamesFor } from "@/services/run-of-show/eventShow";
import { isEndedStatus } from "@/services/run-of-show/showProgress";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { RuntimeStore, V6ShowTimerRuntimeEvent } from "@/services/runtime/runtimeStore";
import { CUE_LABELS, pressRefusal, replayPressLog, replaySegmentRuns, replayShowClock, type CueLevel, type SegmentRun, type ShowClock, type ShowClockStatus, type ShowTimerAction, type TimerSegment } from "@/services/run-of-show/showTimer";

/**
 * The show clock, server side: reads the press log for one event, replays it, and takes a crew
 * press. No AI and no network call: the store is the only thing it touches.
 */

/** What every surface polls. `serverNow` lets a browser see how stale its copy is. */
export interface ShowClockSnapshot {
  eventId: string;
  serverNow: string;
  status: ShowClockStatus;
  segment: { id: string; title: string; durationMs: number; index: number } | null;
  next: { id: string; title: string } | null;
  total: number;
  elapsedMs: number;
  remainingMs: number;
  level: CueLevel;
  cue: string;
}

export const MAX_REASON_LENGTH = 200;
export const PRESS_KEY = /^[a-z0-9-]{8,64}$/;

const DEFAULT_REASON: Record<ShowTimerAction, string> = {
  start: "Started the show clock",
  pause: "Paused the clock",
  resume: "Resumed the clock",
  advance: "Moved to the next segment",
};

export interface ShowClockReading {
  segments: TimerSegment[];
  presses: V6ShowTimerRuntimeEvent[];
  clock: ShowClock;
}

export async function readShowClock(eventId: string, at: number = Date.now(), store: RuntimeStore = getRuntimeStore()): Promise<ShowClockReading> {
  // The poll is often the first thing a fresh instance serves: read the event before its segments.
  const event = await ensureRuntimeEvent(eventId);
  const names = await speakerNamesFor(eventId);
  const segments: TimerSegment[] = showSegmentsFor(eventId, names).map((segment) => ({ id: segment.id, title: segment.title, durationMinutes: segment.durationMinutes }));
  const lists = await Promise.all(markEventIds(eventId).map((id) => store.listShowTimerEvents(id)));
  const presses = lists.flat().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const clock = replayShowClock(segments, presses, at);
  // An ended event has an ended clock, whether or not anyone advanced past the last segment.
  const over = event && event.source !== "seed" && isEndedStatus(event.status);
  return { segments, presses, clock: over ? { ...clock, status: "ended", next: null, level: "ok" } : clock };
}

export function toSnapshot(eventId: string, clock: ShowClock, at: number): ShowClockSnapshot {
  return { eventId, serverNow: new Date(at).toISOString(), ...clock, cue: CUE_LABELS[clock.level] };
}

/** Unknown is unknown: a store that cannot be read gives no snapshot, never a made-up "idle". */
export async function getShowClockSnapshot(eventId: string, at: number = Date.now(), store?: RuntimeStore): Promise<ShowClockSnapshot> {
  const { clock } = await readShowClock(eventId, at, store);
  return toSnapshot(eventId, clock, at);
}

export type PressResult = { ok: true; duplicate: boolean; snapshot: ShowClockSnapshot } | { ok: false; error: string };

export interface PressInput {
  eventId: string;
  /** The segment the caller SAW on the clock (for start: the one to start). A stale press is refused. */
  segmentId: string;
  action: string;
  reason?: string;
  /** The caller's retry key: the same key twice is one press. */
  key: string;
  actorRole: string;
}

const ACTIONS: readonly ShowTimerAction[] = ["start", "pause", "resume", "advance"];

/**
 * One crew press. The caller has already been through requireShowControl; this still treats the
 * input as hostile: the action, key, segment and reason are all checked here, and a press the
 * clock cannot take (stale, double, wrong segment) is refused with a sentence, not applied.
 */
export async function pressShowClock(input: PressInput, store: RuntimeStore = getRuntimeStore(), at: number = Date.now()): Promise<PressResult> {
  const action = ACTIONS.find((candidate) => candidate === input.action);
  if (!action) return { ok: false, error: "That is not a show clock action." };
  if (!PRESS_KEY.test(input.key)) return { ok: false, error: "The press had no valid key. Refresh and try again." };
  const eventId = input.eventId;
  if (!eventId || eventId.length > 120) return { ok: false, error: "Missing event." };
  const reason = (input.reason || "").replace(/\s+/g, " ").trim().slice(0, MAX_REASON_LENGTH) || DEFAULT_REASON[action];
  const id = `tmr-${eventId}-${input.key}`;

  const reading = await readShowClock(eventId, at, store);
  // A retry of a press that already landed (a network blip ate the answer) is done, not an error.
  if (reading.presses.some((press) => press.id === id)) return { ok: true, duplicate: true, snapshot: toSnapshot(eventId, reading.clock, at) };

  const refusal = pressRefusal(reading.clock, action, input.segmentId, reading.segments);
  if (refusal) return { ok: false, error: refusal };

  const now = new Date(at).toISOString();
  await store.appendShowTimerEvent({ id, eventId, segmentId: input.segmentId, action, reason, actorRole: input.actorRole, createdAt: now });

  // Two phones can pass the check above before either has written. The replay then keeps the
  // earlier press and ignores the later one: that caller is told so, and writes no marks.
  const after = await readShowClock(eventId, at, store);
  const mine = replayPressLog(after.segments, after.presses, at).find((row) => row.press.id === id);
  if (mine && !mine.applied) return { ok: false, error: "The show has moved on. Refresh and look again." };

  // Keep every other surface (now/next strip, command centre, client portal) in step: they read
  // the producer's marks, so a start or advance writes the same marks the producer's buttons do.
  const marks: Array<{ segmentId: string; action: "mark_live" | "mark_complete"; offset: number }> = [];
  if (action === "start") marks.push({ segmentId: input.segmentId, action: "mark_live", offset: 0 });
  if (action === "advance") {
    marks.push({ segmentId: input.segmentId, action: "mark_complete", offset: 0 });
    const next = reading.segments[reading.segments.findIndex((segment) => segment.id === input.segmentId) + 1];
    if (next) marks.push({ segmentId: next.id, action: "mark_live", offset: 1 });
  }
  // One live mark and one complete mark per segment, however many people pressed: the id names the
  // segment and the action, not the press, so two phones pressing at once write each mark once.
  const written = await Promise.all(markEventIds(eventId).map((markEvent) => store.listRunOfShowEvents(markEvent)));
  for (const mark of marks) {
    const markId = `ros-${eventId}-${mark.segmentId}-${mark.action}`;
    if (written.flat().some((row) => row.id === markId || (row.segmentId === mark.segmentId && row.action === mark.action))) continue;
    await store.appendRunOfShowEvent({ id: markId, eventId, segmentId: mark.segmentId, action: mark.action, actorRole: input.actorRole, createdAt: new Date(at + mark.offset).toISOString() });
  }

  return { ok: true, duplicate: false, snapshot: toSnapshot(eventId, after.clock, at) };
}

/** One line of the after-show log. */
export interface ShowLogEntry {
  id: string;
  at: string;
  role: string;
  action: ShowTimerAction;
  segmentTitle: string;
  reason: string;
  /** False when the clock ignored it (a second press for a segment that had already moved on). */
  applied: boolean;
}

export interface ShowLog {
  /** Every segment in the show, run or not, in show order. */
  segments: TimerSegment[];
  entries: ShowLogEntry[];
  runs: SegmentRun[];
  overrun: SegmentRun[];
}

/** The after-show view: every press, and which segments ran over and by how much. Crew pages only. */
export async function readShowLog(eventId: string, at: number = Date.now(), store: RuntimeStore = getRuntimeStore()): Promise<ShowLog> {
  const { segments, presses } = await readShowClock(eventId, at, store);
  const titles = new Map(segments.map((segment) => [segment.id, segment.title]));
  const entries = replayPressLog(segments, presses, at).map(({ press, applied }) => ({
    id: press.id,
    at: press.createdAt,
    role: press.actorRole,
    action: press.action,
    segmentTitle: titles.get(press.segmentId) || "A segment no longer in the show",
    reason: press.reason,
    applied,
  }));
  const runs = replaySegmentRuns(segments, presses, at);
  return { segments, entries, runs, overrun: runs.filter((run) => run.overMs > 0) };
}
