import { notFound } from "next/navigation";
import { getEventConfig } from "@/services/events/eventConfigRepository";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/**
 * The event a link names, by id, slug or join code. Answers 404 for a link that matches no event,
 * and only then: a read that failed throws, because "could not look" is not "there is no such
 * event". Every area with an event in its address asks here.
 */
export async function requireEventRecord(param: string): Promise<RuntimeEventRecord> {
  const record = await ensureRuntimeEvent(param);
  if (record) return record;
  // The lookup reads an unmigrated events table as "no match" so that sample events keep working.
  // Ask the store once more without that tolerance: it throws, and the guest gets an error, not a 404.
  await getRuntimeStore().listRuntimeEvents();
  notFound();
}

/** The event a public `/events/[slug]` link points at, as the key to render it by. */
export async function requirePublicEvent(slug: string): Promise<string> {
  const record = await requireEventRecord(slug);
  // A join code typed without its hyphen finds the event but is not a key the page can render by.
  return getEventConfig(slug) ? slug : record.slug;
}
