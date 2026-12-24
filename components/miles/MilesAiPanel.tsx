import { MilesStopSwitch } from "@/components/miles/MilesStopSwitch";
import { LocalTime } from "@/components/shared/LocalTime";
import { SectionCard } from "@/components/shared/SectionCard";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";
import { capsInForce, dollars, utcMonth } from "@/services/miles/aiDoor";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";

/** What Miles's AI may spend, what it has spent, and the switch that stops it. On Settings and on Plans & capacity. */
export async function MilesAiPanel() {
  const store = getRuntimeStore();
  const [actor, settings, month] = await Promise.all([getWorkspaceActor(), store.getMilesAiSettings().catch(() => undefined), store.milesAiSpend({ month: utcMonth(new Date()) }).catch(() => undefined)]);
  const inForce = capsInForce(settings);
  return (
    <div id="miles-ai" className="scroll-mt-24" data-testid="miles-ai-panel" data-live={settings?.capLive ?? "unknown"} data-stopped={settings?.stopped ?? "unknown"}>
      <SectionCard title="Miles · AI producer: spending">
        {!settings || !month ? <p className="text-sm text-amber-900" data-testid="miles-ai-unreadable">Miles&rsquo;s spending could not be read. While it can&rsquo;t be read, no AI call is made.</p> : (
          <>
            <p className="max-w-[65ch] text-sm leading-6 text-slate-700" data-testid="miles-ai-state">{settings.stopped
              ? "Stopped. Miles makes no AI calls. A typed question goes to a person, and his buttons and the show timers keep working."
              : settings.capLive ? "On, inside the caps below. At a cap, Miles goes back to buttons and timers." : "Paid AI is off: the cap in force is $0. Typed questions (TEST events only) use free AI; his buttons and timers cost nothing."}</p>
            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              <div><dt className="text-sm text-slate-700">Spent this month</dt><dd className="text-xl font-semibold text-slate-950" data-testid="miles-ai-month">{dollars(month.cost)}</dd></div>
              <div><dt className="text-sm text-slate-700">Cap per event</dt><dd className="text-xl font-semibold text-slate-950" data-testid="miles-ai-event-cap">{dollars(inForce.event)}</dd></div>
              <div><dt className="text-sm text-slate-700">Cap per month</dt><dd className="text-xl font-semibold text-slate-950" data-testid="miles-ai-month-cap">{dollars(inForce.month)}</dd></div>
            </dl>
            {settings.capLive ? null : <p className="mt-3 text-sm text-slate-700" data-testid="miles-ai-stored">Agreed for when AI is turned on: {dollars(settings.eventCap)} an event and {dollars(settings.monthCap)} a month.</p>}
            {settings.changedBy && settings.changedAt ? <p className="mt-3 text-sm text-slate-700" data-testid="miles-ai-changed">{settings.stopped ? "Stopped" : "Allowed again"} by {settings.changedBy}, <LocalTime iso={settings.changedAt} mode="datetime" />.</p> : null}
          </>
        )}
        <MilesStopSwitch stopped={settings?.stopped ?? false} canAllow={actor?.kind === "owner" || actor?.kind === "user"} />
      </SectionCard>
    </div>
  );
}
