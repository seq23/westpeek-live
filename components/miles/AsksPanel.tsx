import { AskReplyForm } from "@/components/miles/AskReplyForm";
import { OwnerReachWarning } from "@/components/miles/OwnerReachWarning";
import { LocalTime } from "@/components/shared/LocalTime";
import { RefreshEvery } from "@/components/run-of-show/RefreshEvery";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { listEventAsks } from "@/services/miles/concierge";
import { OWNER_NAMES, replyByLabel } from "@/services/miles/handoff";
import { listActivePhones } from "@/services/miles/alerts";
import { markEventIds } from "@/services/run-of-show/eventShow";
import { MILES_LABEL, MILES_TOPICS } from "@/services/miles/voice";

const LOG_ROWS = 100;
const isLate = (replyBy: string) => new Date(replyBy).getTime() < Date.now();

/**
 * Every ask on one event and who owns it, answered from here. The workspace sees all of them and the
 * full message log; the crew page shows only what belongs to the event's host, because what a client
 * or a sponsor asks for is between them and West Peek.
 */
export async function AsksPanel({ eventId, view }: { eventId: string; view: "workspace" | "crew" }) {
  const store = getRuntimeStore();
  const [event, asks] = await Promise.all([ensureRuntimeEvent(eventId), listEventAsks(eventId).catch(() => undefined)]);
  const mine = asks?.filter((ask) => view === "workspace" || (ask.owner || "host") === "host");
  const open = mine?.filter((ask) => ask.status !== "resolved") || [];
  const answered = mine?.filter((ask) => ask.status === "resolved") || [];
  const [log, phones] = view === "workspace"
    ? await Promise.all([Promise.all(markEventIds(eventId).map((id) => store.listMilesMessages(id, LOG_ROWS))).then((lists) => lists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, LOG_ROWS)).catch(() => undefined), listActivePhones().catch(() => undefined)])
    : [[], undefined];
  const zone = event?.timezone || "America/New_York";
  return (
    <section id="asks" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6" data-testid="asks-panel" data-open-count={open.length}>
      <RefreshEvery seconds={20} />
      <h2 className="text-2xl font-black text-slate-950">People waiting for an answer</h2>
      {!mine ? <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="asks-unreadable">The asks could not be read. Refresh in a moment; nothing is lost.</p> : null}
      {mine && !open.length ? <p className="mt-2 text-sm text-slate-600" data-testid="asks-empty">Nobody is waiting. When someone taps Talk to a person, it shows here with who owns it and by when.</p> : null}
      {view === "workspace" && phones && !phones.length ? <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="asks-no-phone">No phone has alerts on, so a client&rsquo;s ask buzzes nobody. <a href="/app/settings#phone-alerts" className="font-semibold underline">Turn them on</a></p> : null}
      {view === "workspace" ? <OwnerReachWarning /> : null}

      <ul className="mt-4 divide-y divide-slate-200">
        {open.map((ask) => (
          <li key={ask.id} className="py-4 first:pt-0" data-testid="ask-row" data-owner={ask.owner || "host"}>
            <p className="whitespace-pre-line break-words text-base font-semibold text-slate-950">{ask.message || ask.subject}</p>
            <p className="mt-1 text-sm text-slate-600">
              {[ask.askerName, ask.askerRole, MILES_TOPICS.find((item) => item.topic === ask.topic)?.label].filter(Boolean).join(" · ")} · <LocalTime iso={ask.createdAt} />
            </p>
            <p className="mt-1 text-sm text-slate-900" data-testid="ask-owner">
              <span className="font-semibold">{ask.ownerName || OWNER_NAMES[ask.owner || "host"]}</span>
              {ask.replyBy ? <> answers by {replyByLabel(ask.replyBy, zone)}{isLate(ask.replyBy) ? <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-800" data-testid="ask-late">late</span> : null}</> : " answers this"}
            </p>
            {ask.emailNotSent ? <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="ask-not-emailed">The email to {ask.ownerName || OWNER_NAMES[ask.owner || "host"]} did not go. Tell them yourself.</p> : null}
            <AskReplyForm eventId={eventId} ticketId={ask.id} askName={view === "workspace"} />
          </li>
        ))}
      </ul>

      {answered.length ? (
        <details className="mt-4 border-t border-slate-200 pt-4">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold text-slate-950">Answered ({answered.length})</summary>
          <ul className="mt-2 space-y-3 text-sm text-slate-700">
            {answered.map((ask) => <li key={ask.id} className="break-words" data-testid="ask-answered"><span className="font-semibold text-slate-950">{ask.message || ask.subject}</span><br />{ask.repliedBy || "The team"}: {ask.reply}</li>)}
          </ul>
        </details>
      ) : null}

      {view === "workspace" ? (
        <details className="mt-4 border-t border-slate-200 pt-4" data-testid="miles-log">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold text-slate-950">Everything {MILES_LABEL} said{log ? ` (${log.length}${log.length === LOG_ROWS ? ", newest first" : ""})` : ""}</summary>
          {!log ? <p className="mt-2 text-sm text-amber-900">The log could not be read.</p> : log.length ? (
            <ol className="mt-2 space-y-3 text-sm text-slate-700">
              {log.map((row) => <li key={row.id} className="break-words" data-testid="miles-log-row"><LocalTime iso={row.createdAt} mode="datetime" /> · {row.askerRole} · {row.button.replace("_", " ")}{row.note ? <><br />They wrote: {row.note}</> : null}<br />{MILES_LABEL}: {row.reply}</li>)}
            </ol>
          ) : <p className="mt-2 text-sm text-slate-600">Nobody has tapped a button on this event yet.</p>}
        </details>
      ) : null}
    </section>
  );
}
