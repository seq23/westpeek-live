import { buildVirtualVenueModel } from "@/services/venue";
import { SessionDirectory } from "@/components/venue/SessionDirectory";
import { VenuePageShell } from "@/components/venue/VenuePageShell";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";

export const metadata = { title: "Sessions | West Peek Live" };

export default async function SessionsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const resolvedParams = await params;
  await ensureRuntimeEvent(resolvedParams.eventId);
  const model = buildVirtualVenueModel(resolvedParams.eventId);
  return (
    <VenuePageShell model={model}>
      <SessionDirectory sessions={model.sessions} eventId={model.eventId} />
    </VenuePageShell>
  );
}
