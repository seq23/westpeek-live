import { isSampleEvent } from "@/services/events/eventConfigRepository";

/**
 * Our own checks of the site put TEST first, in capitals, in the name or the message. On a sample
 * event, which strangers are shown, those rows are left off other visitors' pages. Nothing is
 * deleted: the writer still sees their own, crew and owner see everything, and a real event shows
 * every row as it always has.
 */
export function hiddenFromSampleVisitors(eventId: string, writtenBy: string | undefined, viewer: string | undefined, ...texts: Array<string | undefined>) {
  if (writtenBy && writtenBy === viewer) return false;
  return isSampleEvent(eventId) && texts.some((text) => /^TEST\b/.test((text || "").trim()));
}
