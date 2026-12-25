import { getEventConfig } from "@/services/events/eventConfigRepository";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";

/**
 * The browser tab of a public event page. A title is a label, never a gate: an event that cannot be
 * read leaves the product name, and the page itself still answers 404 or fails as before.
 */
export async function publicEventTabTitle(slug: string, page?: string): Promise<{ title: string }> {
  await ensureRuntimeEvent(slug).catch(() => undefined);
  return { title: [page, getEventConfig(slug)?.name, "West Peek Live"].filter(Boolean).join(" | ") };
}
