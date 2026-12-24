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

/** Never throws: counting a visit must not break the page the visitor is on. */
export async function recordAnalyticsEvent(input: Omit<V4AnalyticsEvent, "id" | "createdAt">): Promise<V4AnalyticsEvent> {
  const event = buildAnalyticsEvent(input);
  try {
    await getRuntimeStore().appendAnalyticsEvent(event);
  } catch (error) {
    console.error(`[${ANALYTICS_SAVE_FAILED}] ${event.kind} on ${event.eventId}: ${error instanceof Error ? error.message : "unknown error"}`);
    if (unmarked.length < 500) {
      unmarked.push({
        id: randomId("audit"),
        agencyId: "west-peek",
        eventId: event.eventId,
        actorUserId: "system",
        actorRole: "system",
        action: ANALYTICS_SAVE_FAILED,
        resourceType: "analytics_event",
        resourceId: event.id,
        createdAt: event.createdAt,
        visibility: "system_only",
      });
    }
  }
  await writeMarks();
  return event;
}
