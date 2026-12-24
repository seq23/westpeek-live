import { zonedLocalToIso } from "@/services/events/eventRepository";
import { listEventAsks } from "@/services/miles/concierge";
import { appUrl } from "@/services/miles/notifyOwner";
import { getEventReport, unsavedNote, type EventReport } from "@/services/reports/eventReport";
import { readShowLog } from "@/services/run-of-show/showClockService";
import type { TimerSegment } from "@/services/run-of-show/showTimer";
import { buildVirtualVenueModel } from "@/services/venue";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/** The morning after a show: the client's figures and replay links, and the producer's short recap. */

export const REPORT_HOUR = 8;
const HOUR = 3_600_000;
/** A show that ends at 6 AM is not reported at 8 the same morning. */
const MIN_AFTER_END = 4 * HOUR;

export function reportDueAt(event: Pick<RuntimeEventRecord, "endAt" | "timezone">): number {
  const earliest = new Date(event.endAt).getTime() + MIN_AFTER_END;
  for (let day = 0; day < 3; day += 1) {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: event.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(new Date(event.endAt).getTime() + day * 24 * HOUR));
    const at = new Date(zonedLocalToIso(`${date}T0${REPORT_HOUR}:00`, event.timezone)).getTime();
    if (at >= earliest) return at;
  }
  return earliest;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function figureLines(report: EventReport) {
  return report.sections.filter((section) => section.id !== "show").flatMap((section) => section.figures).filter((item) => item.id !== "analytics").map((item) => `${item.label}: ${item.value}`).join("\n");
}

/** Only segments the producer marked are timed; the rest are said to be untimed, never "on time". */
export function timingText(report: EventReport): string {
  const count = (timing: string) => report.segments.filter((segment) => segment.timing === timing).length;
  const late = report.segments.filter((segment) => segment.timing === "late");
  const lines = [
    count("on_time") ? `${plural(count("on_time"), "segment")} ran on time.` : "",
    ...late.map((segment) => `${segment.title}: ${[segment.startedLateMinutes ? `started ${segment.startedLateMinutes} min late` : "", segment.overranMinutes ? `ran ${segment.overranMinutes} min over` : ""].filter(Boolean).join(", ") || "ran late"}.`),
    count("skipped") ? `${plural(count("skipped"), "segment")} ${count("skipped") === 1 ? "was" : "were"} skipped.` : "",
    count("not_timed") ? `${plural(count("not_timed"), "segment")} ${count("not_timed") === 1 ? "was" : "were"} not timed.` : "",
  ].filter(Boolean);
  return lines.join("\n") || "No segment was timed.";
}

/** A replay is linked only when there is a recording to play. */
export function replayText(eventId: string): string {
  const ready = buildVirtualVenueModel(eventId).replays.filter((replay) => replay.status === "available");
  if (ready.length) return `Replays:\n${ready.map((replay) => `${replay.title}: ${appUrl(replay.href)}`).join("\n")}`;
  return `No recording is ready to watch yet. If one is added, it will be on the replay page: ${appUrl(`/venue/${eventId}/replay`)}`;
}

/** A copy of this show's running order to start the next one from. Miles never prices: the draft carries no price. */
export function nextShowDraft(segments: TimerSegment[]): string {
  if (!segments.length) return "";
  return `Draft for next time, a copy of this running order. No price in it: Scooter prices it.\n${segments.map((segment, index) => `${index + 1}. ${segment.title}, ${plural(segment.durationMinutes, "minute")}`).join("\n")}`;
}

export interface MorningFacts { client: Record<string, string>; recap: string }

/** Undefined when the show recorded nothing: there is no report to send. Throws when it cannot be read. */
export async function morningFacts(event: RuntimeEventRecord, now: number): Promise<MorningFacts | undefined> {
  const [report, log, asks] = await Promise.all([getEventReport(event.id), readShowLog(event.id, now), listEventAsks(event.id)]);
  if (!report.hasData) return undefined;
  const timing = timingText(report);
  const replays = replayText(event.id);
  const open = asks.filter((ask) => ask.status !== "resolved");
  const presses = log.entries.filter((entry) => entry.applied);
  const recap = [
    ...(report.unsaved ? [unsavedNote(report.unsaved)] : []),
    timing,
    open.length ? `${plural(open.length, "ask")} still waiting for an answer:\n${open.slice(0, 10).map((ask) => `${ask.askerName || ask.askerRole || "Someone"}: ${ask.topic === "legal" ? "a legal, press or recording question" : ask.message || ask.subject}`).join("\n")}` : "Every ask was answered.",
    presses.length ? `Show clock, ${plural(presses.length, "press", "presses")}:\n${presses.slice(-20).map((entry) => `${entry.segmentTitle}: ${entry.action.replace(/_/g, " ")}${entry.reason ? ` (${entry.reason})` : ""}`).join("\n")}` : "Nobody used the show clock.",
    replays,
    nextShowDraft(log.segments),
  ].filter(Boolean).join("\n\n");
  return { client: { event: event.name, figures: [figureLines(report), unsavedNote(report.unsaved)].filter(Boolean).join("\n\n"), timing, replays }, recap };
}
