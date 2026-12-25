import { buildVirtualVenueModel, findSession } from "@/services/venue";
import { SessionRoomExperience } from "@/components/venue/SessionRoomExperience";
import { VenuePageShell } from "@/components/venue/VenuePageShell";
import { requireEventRecord } from "@/services/events/requirePublicEvent";

export const metadata = { title: "Session | West Peek Live" };

export default async function SessionRoomPage({ params }: { params: Promise<{ eventId: string; sessionId: string }> }) {
  const resolvedParams = await params;
  // Pages render beside their layout, so without this an unknown event crashes here (logged) behind the 404.
  await requireEventRecord(resolvedParams.eventId);
  const model = buildVirtualVenueModel(resolvedParams.eventId);
  const session = findSession(model.sessions, resolvedParams.sessionId);
  return (
    <VenuePageShell model={model}>
      <SessionRoomExperience model={model} session={session} />
    </VenuePageShell>
  );
}
