import { ANALYTICS_SAVE_FAILED } from "@/services/analytics/analyticsEventService";
import type { V6RuntimeSnapshot } from "@/services/runtime/runtimeStore";

export interface SponsorNumbers {
  /** People who shared their details at this booth, each counted once. */
  leads: number;
  /** Times the booth page was opened. */
  opens: number;
  /** Attendee actions the event failed to save, so the numbers above may be low. */
  unsaved: number;
}

type Snapshot = Pick<V6RuntimeSnapshot, "sponsorLeadOptIns" | "analyticsEvents" | "auditLogs">;

/** The sponsor's own numbers and nobody else's: one event, one booth. */
export function sponsorNumbers(snapshot: Snapshot, eventId: string, boothId: string, hidden: ReadonlySet<string>): SponsorNumbers {
  const leads = new Set(snapshot.sponsorLeadOptIns
    .filter((item) => item.eventId === eventId && item.sponsorBoothId === boothId && !hidden.has(item.attendeeId))
    .map((item) => item.attendeeId));
  return {
    leads: leads.size,
    opens: snapshot.analyticsEvents.filter((item) => item.eventId === eventId && item.kind === "attendee_visited_sponsor_booth" && item.subjectId === boothId).length,
    unsaved: snapshot.auditLogs.filter((log) => log.eventId === eventId && log.action === ANALYTICS_SAVE_FAILED).length,
  };
}
