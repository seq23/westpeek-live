import { isSampleEvent } from "@/services/events/eventConfigRepository";
import { buildVirtualVenueModel } from "@/services/venue";
import { ReplayCenter } from "@/components/venue/ReplayCenter";
import { ReplayRecordingStatusPanel } from "@/components/venue/ReplayRecordingStatusPanel";
import { VenuePageShell } from "@/components/venue/VenuePageShell";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { SupersededCodeNotice } from "@/components/access/SupersededCodeNotice";
import { getCrewViewer } from "@/lib/auth/crewViewer";
import { commandBarVisibleTo } from "@/lib/navigation/eventCommandSurfaces";

export const metadata = { title: "Replay | West Peek Live" };

export default async function ReplayPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams?: Promise<{ codeChanged?: string }> }) {
  const resolvedParams = await params;
  const query = searchParams ? await searchParams : undefined;
  await ensureRuntimeEvent(resolvedParams.eventId);
  const model = buildVirtualVenueModel(resolvedParams.eventId);
  // The recording note is for production. It renders for the owner and operator cookies only, the
  // same rule as the command bar; an attendee (or a failed cookie read) never sees it.
  const crewView = await getCrewViewer(model.eventId).then(commandBarVisibleTo).catch(() => false);

  return (
    <VenuePageShell model={model} surface="replay">
      <div className="space-y-6">
        <SupersededCodeNotice oldCode={query?.codeChanged} />
        <ReplayCenter eventId={model.eventId} replays={model.replays} sample={isSampleEvent(model.eventId)} />
        {crewView ? <ReplayRecordingStatusPanel /> : null}
      </div>
    </VenuePageShell>
  );
}
