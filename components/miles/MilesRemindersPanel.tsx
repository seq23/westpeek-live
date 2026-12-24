import Link from "next/link";
import { MilesEmailForm } from "@/components/miles/MilesEmailForm";
import { LocalTime } from "@/components/shared/LocalTime";
import { SectionCard } from "@/components/shared/SectionCard";
import { setMilesRemindersAction } from "@/lib/actions/milesActions";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { isWestPeekOwnEvent } from "@/services/miles/handoff";
import { reportDueAt } from "@/services/miles/morningReport";
import { checkIsStale, getRemindersState, HELD_UNSUBSCRIBE_UNREADABLE, LADDER, REPORT_RUNG } from "@/services/miles/reminders";
import { templateStandings } from "@/services/miles/templates";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";

/** One event's reminder ladder: the switch, when each email goes, and what went. */
export async function MilesRemindersPanel({ eventId }: { eventId: string }) {
  const event = await ensureRuntimeEvent(eventId);
  if (!event || event.source === "seed") return null;
  const store = getRuntimeStore();
  const read = await Promise.all([getWorkspaceActor(), getRemindersState(event.id), templateStandings(), store.listMilesSends(event.id), store.getMilesCheck()]).catch(() => undefined);
  if (!read) return <SectionCard title="Miles · AI producer: reminders"><p className="text-sm text-amber-900" data-testid="miles-reminders-unreadable">Reminders could not be read. Reload the page.</p></SectionCard>;
  const [actor, state, standings, sends, check] = read;
  const on = state?.on === true;
  const approved = new Set(standings.filter((item) => item.approved).map((item) => item.template.id));
  const stale = on && checkIsStale(check);
  const canSwitch = on ? Boolean(actor) : Boolean(actor && actor.kind !== "operator");
  return (
    <div id="miles-reminders" className="scroll-mt-24" data-testid="miles-reminders-panel" data-on={on}>
      <SectionCard title="Miles · AI producer: reminders">
        <p className="max-w-[65ch] text-sm leading-6 text-slate-700" data-testid="miles-reminders-state">
          {on ? "On for this event. Miles sends each approved email at its time." : "Off for this event. Miles sends nobody anything."}
          {state ? <> Switched {on ? "on" : "off"} by {state.changedBy}, <LocalTime iso={state.changedAt} mode="datetime" />.</> : null}
        </p>
        {!on && !isWestPeekOwnEvent(event) ? <p className="mt-2 max-w-[65ch] text-sm text-amber-900" data-testid="miles-reminders-client-note">This is a client&rsquo;s event. Miles works no paying client&rsquo;s show until he has had two clean runs on West Peek&rsquo;s own.</p> : null}
        {stale ? <p className="mt-2 max-w-[65ch] text-sm font-semibold text-red-800" data-testid="miles-reminders-stale">The five-minute check has {check ? <>not run since <LocalTime iso={check.ranAt} mode="datetime" /></> : "never run"}, so nothing is sending. Send by hand above.</p> : null}
        {on && check?.note.includes(`${event.name}: ${HELD_UNSUBSCRIBE_UNREADABLE}`) ? <p className="mt-2 max-w-[65ch] text-sm font-semibold text-red-800" role="alert" data-testid="miles-reminders-held">{HELD_UNSUBSCRIBE_UNREADABLE} at the last check, so no email went for this event. Miles tries again every five minutes.</p> : null}
        <ul className="mt-4 divide-y divide-slate-200">
          {[...LADDER, REPORT_RUNG].map((rung) => {
            const mine = sends.filter((send) => send.rung === rung.id);
            const count = (status: string) => mine.filter((send) => send.status === status).length;
            const due = rung === REPORT_RUNG ? reportDueAt(event) : new Date(event.startAt).getTime() - rung.before * 60_000;
            const reason = mine.find((send) => send.status === "failed")?.reason;
            return (
              <li key={rung.id} className="py-3 text-sm" data-testid={`miles-rung-${rung.id}`}>
                <p className="font-semibold text-slate-950">{rung.label}</p>
                <p className="mt-1 text-slate-700">
                  {approved.has(rung.template) ? <LocalTime iso={new Date(due).toISOString()} mode="datetime" /> : <span className="text-amber-900">Waiting for Scooter&rsquo;s yes on the words</span>}
                  {mine.length ? <span data-testid={`miles-rung-count-${rung.id}`}> · {count("sent")} sent{count("failed") ? `, ${count("failed")} failed` : ""}{count("claimed") ? `, ${count("claimed")} not confirmed` : ""}</span> : null}
                </p>
                {reason ? <p className="mt-1 text-red-800">{reason}</p> : null}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 max-w-[65ch] text-sm text-slate-700">A speaker with their own segment is reminded before that segment, not before the show. The words are in <Link className="underline" href="/app/settings#miles-emails">Settings</Link>.</p>
        <div className="mt-4">
          <MilesEmailForm key={on ? "off" : "on"} action={setMilesRemindersAction} fields={{ eventId: event.id, on: on ? "no" : "yes" }} label={on ? "Switch reminders off" : "Switch reminders on"} solid={!on} disabled={!canSwitch} testId="miles-reminders-switch" />
          {canSwitch ? null : <p className="mt-2 text-sm text-slate-700">Switching on takes the owner or signed-in staff.</p>}
        </div>
      </SectionCard>
    </div>
  );
}
