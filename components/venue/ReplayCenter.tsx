import type { VirtualVenueReplay } from "@/types/virtualVenue";
import { AnalyticsBeacon } from "@/components/analytics/AnalyticsBeacon";
import { ReplayCard, replayIsWatchable } from "./ReplayCard";
import { VenueBrowse } from "./VenueBrowse";

export function ReplayCenter({ eventId, replays, sample = false }: { eventId: string; replays: VirtualVenueReplay[]; sample?: boolean }) {
  // Say plainly whether there is anything to watch; never promise a recording nothing will make.
  const line = sample ? "This is a sample event, so there is nothing recorded." : replays.some(replayIsWatchable) ? "Pick a session to watch it again." : "No replay is posted for this event. If one is added, it will be on this page.";
  return (
    <>
      <AnalyticsBeacon eventId={eventId} kind="replay_watched" metadata={{ replayCount: replays.length }} />
      <VenueBrowse
        eyebrow="Replay"
        title="Watch it again"
        intro={line}
        count={replays.length}
        empty={{ title: "Nothing to replay.", line, actionHref: `/venue/${eventId}/stage`, actionLabel: "Back to the main stage", testId: "replay-empty" }}
      >
        <div className="grid gap-4 md:grid-cols-3">{replays.map((replay) => <ReplayCard key={replay.id} replay={replay} sample={sample} />)}</div>
      </VenueBrowse>
    </>
  );
}
