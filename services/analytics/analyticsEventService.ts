import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { randomId } from "@/lib/security/portableCrypto";
import type { AuditLog } from "@/types/core";
import type { V4AnalyticsEvent } from "@/types/v4";

/** The mark the event report reads: an attendee action happened and its count could not be saved. */
export const ANALYTICS_SAVE_FAILED = "analytics_save_failed";

/** Marks the store would not take yet. Written on the next call that reaches it. */
const unmarked: AuditLog[] = [];

export function buildAnalyticsEvent(input: Omit<V4AnalyticsEvent, "id" | "createdAt">): V4AnalyticsEvent {
  return {
    id: randomId("analytics"),
    createdAt: new Date().toISOString(),
    ...input,
  };
}

async function writeMarks() {
  // Taken out before writing, so two calls at once never write one mark twice.
  for (const mark of unmarked.splice(0)) {
    try {
      await getRuntimeStore().appendAuditLog(mark);
    } catch {
      unmarked.push(mark);
    }
  }
}

function markUnsaved(eventId: string, resourceType: string, resourceId: string, createdAt: string) {
  if (unmarked.length >= 500) return;
  unmarked.push({
    id: randomId("audit"),
    agencyId: "west-peek",
    eventId,
    actorUserId: "system",
    actorRole: "system",
    action: ANALYTICS_SAVE_FAILED,
    resourceType,
    resourceId,
    createdAt,
    visibility: "system_only",
  });
}

/**
 * A registered person's browser opened a venue page: the report's "Came in" counts them. Only the
 * first time is written, so this never rewrites a session a crew member has since removed.
 * Never throws, and a save that fails marks the report as incomplete.
 */
export async function recordAttendeeSeen(eventId: string, sessionId: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await getRuntimeStore().markAttendeeSeen(eventId, sessionId, now);
  } catch (error) {
    console.error(`[${ANALYTICS_SAVE_FAILED}] came in on ${eventId}: ${error instanceof Error ? error.message : "unknown error"}`);
    markUnsaved(eventId, "attendee_session", sessionId, now);
    await writeMarks();
  }
}

/** Never throws: counting a visit must not break the page the visitor is on. */
export async function recordAnalyticsEvent(input: Omit<V4AnalyticsEvent, "id" | "createdAt">): Promise<V4AnalyticsEvent> {
  const event = buildAnalyticsEvent(input);
  try {
    await getRuntimeStore().appendAnalyticsEvent(event);
  } catch (error) {
    console.error(`[${ANALYTICS_SAVE_FAILED}] ${event.kind} on ${event.eventId}: ${error instanceof Error ? error.message : "unknown error"}`);
    markUnsaved(event.eventId, "analytics_event", event.id, event.createdAt);
  }
  await writeMarks();
  return event;
}
