import { OwnerReachWarning } from "@/components/miles/OwnerReachWarning";
import { PhoneAlertsSwitch } from "@/components/miles/PhoneAlertsSwitch";
import { LocalTime } from "@/components/shared/LocalTime";
import { SectionCard } from "@/components/shared/SectionCard";
import { ALERT_BAR_SECONDS, listActivePhones, secondsToPhone } from "@/services/miles/alerts";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { MilesAlert } from "@/types/miles";

function outcome(alert: MilesAlert) {
  const seconds = secondsToPhone(alert);
  if (seconds !== undefined) return seconds <= ALERT_BAR_SECONDS ? `on a phone in ${seconds} s` : `on a phone in ${seconds} s, slower than the ${ALERT_BAR_SECONDS} s we aim for`;
  if (alert.accepted) return "sent, no phone has shown it yet";
  return `reached nobody: ${alert.lastError || "no phone took it"}`;
}

/** Show alerts on the producer's phone: the switch, which phones have them, and how fast the last ones landed. */
export async function PhoneAlertsPanel() {
  const [phones, alerts] = await Promise.all([listActivePhones().catch(() => undefined), getRuntimeStore().listMilesAlerts(5).catch(() => undefined)]);
  return (
    <div id="phone-alerts" className="scroll-mt-24" data-testid="phone-alerts-panel">
      <SectionCard title="Show alerts on your phone">
        <p className="mb-4 max-w-[65ch] text-sm leading-6 text-slate-700">Buzzes for two things only: a client asks for a person, or the show has a serious problem. Everything else stays in the event&rsquo;s log.</p>
        <PhoneAlertsSwitch />
        <OwnerReachWarning />
        {!phones || !alerts ? <p className="mt-4 text-sm text-amber-900" data-testid="phone-alerts-unreadable">The list of phones and alerts could not be read. Refresh in a moment.</p> : (
          <>
            <p className="mt-4 text-sm text-slate-700" data-testid="phone-alerts-count" data-count={phones.length}>{phones.length ? `On for: ${phones.map((phone) => `${phone.label} (${phone.addedBy})`).join(", ")}.` : "No phone has alerts on yet."}</p>
            {alerts.length ? <ul className="mt-3 space-y-2 text-sm text-slate-700">{alerts.map((alert) => <li key={alert.id} className="break-words" data-testid="phone-alert-row" data-kind={alert.kind} data-seconds={secondsToPhone(alert) ?? ""}><span className="font-semibold text-slate-950">{alert.title}</span><br /><LocalTime iso={alert.createdAt} mode="datetime" />, {outcome(alert)}</li>)}</ul> : null}
          </>
        )}
      </SectionCard>
    </div>
  );
}
