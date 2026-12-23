import { ShowClockPanel } from "@/components/run-of-show/ShowClockPanel";
import { showSegmentsFor, speakerNamesFor } from "@/services/run-of-show/eventShow";
import { getShowClockSnapshot } from "@/services/run-of-show/showClockService";

/**
 * Server wrapper: reads the first snapshot so the page paints with the clock already on it, then
 * hands over to the polling panel. If the first read fails the panel starts empty and says it is
 * reconnecting; it never starts as "not started". With a speakerId it also names the segments that
 * speaker is on, so their screen can say "That is you" and "You are next".
 */
export async function ShowClockSection({ eventId, canControl = false, tone = "crew", speakerId }: { eventId: string; canControl?: boolean; tone?: "crew" | "speaker"; speakerId?: string }) {
  const initial = await getShowClockSnapshot(eventId).catch(() => null);
  const mine = speakerId ? showSegmentsFor(eventId, await speakerNamesFor(eventId).catch(() => new Map<string, string>())).filter((segment) => segment.speakerIds.includes(speakerId)).map((segment) => segment.id) : [];
  return <ShowClockPanel eventId={eventId} initial={initial} canControl={canControl} tone={tone} mineSegmentIds={mine} />;
}
