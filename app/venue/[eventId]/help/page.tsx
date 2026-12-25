import { buildVirtualVenueModel } from "@/services/venue";
import { VenueHelpCenter } from "@/components/venue/VenueHelpCenter";
import { VenuePageShell } from "@/components/venue/VenuePageShell";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";

export const metadata = { title: "Help | West Peek Live" };

export default async function HelpPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ help?: string }> }) {
  const resolvedParams = await params;
  const { help } = await searchParams;
  await ensureRuntimeEvent(resolvedParams.eventId);
  const model = buildVirtualVenueModel(resolvedParams.eventId);
  return (
    <VenuePageShell model={model}>
      <VenueHelpCenter model={model} helpOutcome={help} />
    </VenuePageShell>
  );
}
