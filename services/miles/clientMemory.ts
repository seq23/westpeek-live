import { isWestPeekOwnEvent } from "@/services/miles/handoff";
import { saysMoney } from "@/services/miles/moneyGuard";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { V6SupportRequestRuntimeEvent } from "@/services/runtime/runtimeStore";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/**
 * What a client asked for on an earlier event, so they don't start from nothing on the next one.
 * Rows belong to one client id and are read for that id only. An event with no client record has no
 * memory, and neither do West Peek's own events: people with a client link there are not one client.
 */
type MemoryEvent = Pick<RuntimeEventRecord, "id" | "clientId" | "clientSlug">;
export interface LastAsk { eventName: string; asked: string }

const clientOf = (event: MemoryEvent) => (isWestPeekOwnEvent(event) ? undefined : event.clientId);

export type ForgetOutcome = { status: "forgotten"; count: number } | { status: "nothing" | "refused" | "unavailable" };

/**
 * Delete what Miles remembers about one client. The owner only. The notes are read first: if they cannot
 * be read, nothing is deleted. An id that is empty or nobody's deletes nothing.
 */
export async function forgetClient(clientId: string, actor: { kind: string; id: string } | null): Promise<ForgetOutcome> {
  if (actor?.kind !== "owner") return { status: "refused" };
  if (!clientId) return { status: "nothing" };
  try {
    const store = getRuntimeStore();
    if (!(await store.listMilesClientMemory(clientId, 1)).length) return { status: "nothing" };
    const count = await store.deleteMilesClientMemory(clientId);
    // The record says who and how many, never the words that were deleted.
    await store.appendAuditLog({ id: `miles-forget-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`, agencyId: "west-peek", actorUserId: actor.id, actorRole: "owner", action: "miles_memory_deleted", resourceType: "client", resourceId: clientId, visibility: "system_only", metadata: { notes: count }, createdAt: new Date().toISOString() }).catch(() => undefined);
    return { status: "forgotten", count };
  } catch {
    return { status: "unavailable" };
  }
}

/** Legal, press and recording asks are between the asker and Sequoia: never remembered. */
export async function rememberAsk(ticket: V6SupportRequestRuntimeEvent, event: MemoryEvent & Pick<RuntimeEventRecord, "name">): Promise<void> {
  const clientId = clientOf(event);
  if (!clientId || ticket.askerRole !== "client" || ticket.topic === "legal" || !ticket.message) return;
  await getRuntimeStore().appendMilesClientMemory({ id: `memory-${ticket.id}`, clientId, eventId: event.id, eventName: event.name, asked: ticket.message, createdAt: ticket.createdAt });
}

/** Their newest ask from another event. Words about money are not repeated by Miles, not even theirs. */
export async function lastAskElsewhere(event: MemoryEvent): Promise<LastAsk | undefined> {
  const clientId = clientOf(event);
  if (!clientId) return undefined;
  const found = (await getRuntimeStore().listMilesClientMemory(clientId, 50)).find((memory) => memory.eventId !== event.id && !saysMoney(memory.asked));
  return found && { eventName: found.eventName, asked: found.asked };
}
