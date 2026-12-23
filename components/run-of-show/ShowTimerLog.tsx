import { showTimezone } from "@/services/run-of-show/eventShow";
import { readShowLog, type ShowLog } from "@/services/run-of-show/showClockService";
import { formatCountdown } from "@/services/run-of-show/showTimer";

const ACTION_WORDS: Record<string, string> = { start: "Started the clock", pause: "Paused", resume: "Resumed", advance: "Moved on" };

/** Hours, minutes and seconds in the show's own time zone, so two presses in one minute still read in order. */
export function pressTime(iso: string, timeZone?: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", second: "2-digit", ...(timeZone ? { timeZone } : { timeZoneName: "short" }) }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }).format(date);
  }
}

/** The pure part: what the after-show view says, given a log. Kept apart so it can be tested without a page. */
export function ShowTimerLogView({ log, timeZone }: { log: ShowLog; timeZone?: string }) {
  return (
    <section className="min-w-0 rounded-3xl border border-slate-300 bg-white p-4 shadow-sm sm:p-6" data-testid="show-log">
      <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">After the show</p>
      <h2 className="mt-1 text-xl font-black tracking-tight">Show clock log</h2>
      <p className="mt-1 text-sm text-slate-700">Every press on the show clock, who pressed it and why. Crew only.</p>

      <h3 className="mt-4 text-sm font-black uppercase tracking-[0.18em] text-slate-600">Ran over</h3>
      {log.runs.length === 0 ? (
        <p className="mt-1 text-sm text-slate-700" data-testid="show-log-overrun-none">Nothing has run yet.</p>
      ) : log.overrun.length === 0 ? (
        <p className="mt-1 text-sm text-slate-700" data-testid="show-log-overrun-none">No segment ran over its slot.</p>
      ) : (
        <ul className="mt-1 grid gap-1 text-sm" data-testid="show-log-overrun">
          {log.overrun.map((run) => (
            <li key={run.segmentId} className="break-words" data-testid="show-log-overrun-row" data-segment={run.segmentId}>
              <strong>{run.title}</strong>: ran over by {formatCountdown(run.overMs)} (slot {formatCountdown(run.plannedMs)}, ran {formatCountdown(run.ranMs)}){run.inProgress ? " so far, still on the clock" : ""}
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-4 text-sm font-black uppercase tracking-[0.18em] text-slate-600">Presses</h3>
      {log.entries.length === 0 ? (
        <p className="mt-1 text-sm text-slate-700" data-testid="show-log-empty">No presses yet.</p>
      ) : (
        <ol className="mt-1 grid gap-2" data-testid="show-log-entries">
          {log.entries.map((entry) => (
            <li key={entry.id} className="min-w-0 break-words rounded-2xl border border-slate-200 p-3 text-sm" data-testid="show-log-entry" data-action={entry.action} data-applied={entry.applied ? "yes" : "no"}>
              <span className="font-black">{pressTime(entry.at, timeZone)}</span> · {entry.role} · {ACTION_WORDS[entry.action] || entry.action} · {entry.segmentTitle}
              <br />
              <span className="text-slate-700">{entry.reason}</span>
              {entry.applied ? null : <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900" data-testid="show-log-ignored">The clock ignored this one: the show had already moved on.</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * Server wrapper, mounted only on pages a crew member who can press the clock reaches. A log that
 * cannot be read says so; it never reads as an empty show.
 */
export async function ShowTimerLog({ eventId }: { eventId: string }) {
  const log = await readShowLog(eventId).catch(() => null);
  if (!log) {
    return (
      <section className="rounded-3xl border border-slate-300 bg-white p-4 shadow-sm sm:p-6" data-testid="show-log" data-state="unreadable">
        <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">After the show</p>
        <p className="mt-2 text-sm text-slate-700" data-testid="show-log-unreadable">The show clock log could not be read just now. Reload to try again.</p>
      </section>
    );
  }
  return <ShowTimerLogView log={log} timeZone={showTimezone(eventId)} />;
}
