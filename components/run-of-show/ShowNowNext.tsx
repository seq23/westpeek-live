import { formatEventTime } from "@/lib/utils/format";
import { getEventShow, showTimezone } from "@/services/run-of-show/eventShow";
import { getShowClockSnapshot } from "@/services/run-of-show/showClockService";
import { formatCountdown } from "@/services/run-of-show/showTimer";
import { listAsksFor, toAskView } from "@/services/miles/concierge";
import { RefreshEvery } from "@/components/run-of-show/RefreshEvery";

/**
 * "What is on now, and what is next" for a client watching their own show. Read-only, server
 * rendered (the client portal is already behind its gate) and refreshed by the page itself every
 * 20 seconds. It reads the same show every other screen reads, plus the show clock when the crew
 * has started it, so it never disagrees with the green room.
 *
 * It also says how far behind the show is, and which of the client's asks are open and who has each
 * (Miles phase 3), so "who is on it?" never needs a text message.
 *
 * It says nothing it does not know: before the show starts it says "Not started yet", and if the
 * show cannot be read it says so instead of showing an empty "next".
 */
export async function ShowNowNext({ eventId }: { eventId: string }) {
  const [show, clock, tickets] = await Promise.all([getEventShow(eventId).catch(() => undefined), getShowClockSnapshot(eventId).catch(() => undefined), listAsksFor(eventId, { role: "client", key: `client-${eventId}` }).catch(() => undefined)]);
  const timezone = showTimezone(eventId);
  const openAsks = tickets?.filter((ticket) => ticket.status !== "resolved").map((ticket) => toAskView(ticket, timezone || "America/New_York"));
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6" data-testid="show-now-next" aria-label="Now and next">
      <RefreshEvery seconds={20} />
      <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">{show?.current ? "Live now" : "Now and next"}</p>
      {!show ? (
        <p className="mt-2 text-sm text-slate-600" data-testid="show-now-next-unknown">We cannot read the show right now. Your production team has the live view.</p>
      ) : (
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-2xl bg-emerald-50 p-4" data-testid="show-now">
            <p className="text-xs font-bold uppercase text-emerald-800">On now</p>
            {show.current ? (
              <>
                <p className="mt-1 break-words text-lg font-black text-slate-950">{show.current.segment.title}</p>
                {show.delay
                  ? <p className="mt-1 text-sm font-semibold text-slate-900" data-testid="show-behind">About {show.delay.minutes} min behind</p>
                  : show.current.decidedBy === "mark" ? <p className="mt-1 text-sm text-slate-700" data-testid="show-behind">On time</p> : null}
                {clock?.status === "running" || clock?.status === "paused" ? (
                  <p className="mt-1 text-sm text-slate-700" data-testid="show-now-left">
                    {clock.remainingMs < 0 ? `Running over by ${formatCountdown(-clock.remainingMs)}` : `${formatCountdown(clock.remainingMs)} left`}
                    {clock.status === "paused" ? " (paused)" : ""}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="mt-1 text-lg font-black text-slate-700">{show.finished ? "The show is over" : "Not started yet"}</p>
            )}
          </div>
          <div className="min-w-0 rounded-2xl bg-slate-50 p-4" data-testid="show-next">
            <p className="text-xs font-bold uppercase text-slate-500">Next up</p>
            {show.next ? (
              <>
                <p className="mt-1 break-words text-lg font-black text-slate-950">{show.next.segment.title}</p>
                <p className="mt-1 text-sm text-slate-600">Scheduled {formatEventTime(show.next.segment.startAt, timezone)}</p>
              </>
            ) : (
              <p className="mt-1 text-lg font-black text-slate-700">{show.finished || show.current ? "Nothing after this" : "Nothing scheduled"}</p>
            )}
          </div>
        </div>
      )}
      <div className="mt-4 border-t border-slate-200 pt-4 text-sm leading-6 text-slate-700" data-testid="client-open-asks" data-count={openAsks?.length ?? ""}>
        {!openAsks ? <p>We cannot read your open asks right now. They are saved, and your production team has them.</p>
          : openAsks.length ? <ul className="space-y-2" aria-label="Your open asks">{openAsks.map((ask) => <li key={ask.id} className="break-words"><span className="font-semibold text-slate-950">{ask.message}</span><br />{ask.ownerName} has it. Reply by {ask.replyByLabel}.</li>)}</ul>
          : <p>You have no open asks.</p>}
      </div>
    </section>
  );
}
