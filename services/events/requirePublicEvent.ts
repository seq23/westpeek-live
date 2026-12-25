import { notFound } from "next/navigation";
import { getEventConfig } from "@/services/events/eventConfigRepository";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";

/**
 * The event a public `/events/[slug]` link points at, as the key to render it by. Answers 404 for a
 * link that matches no event, and only then: a read that failed throws, because "could not look" is
 * not "there is no such event".
 */
export async function requirePublicEvent(slug: string): Promise<string> {
  const record = await ensureRuntimeEvent(slug);
  // A join code typed without its hyphen finds the event but is not a key the page can render by.
  if (record) return getEventConfig(slug) ? slug : record.slug;
  // The lookup reads an unmigrated events table as "no match" so that sample events keep working.
  // Ask the store once more without that tolerance: it throws, and the guest gets an error, not a 404.
  await getRuntimeStore().listRuntimeEvents();
  notFound();
}
