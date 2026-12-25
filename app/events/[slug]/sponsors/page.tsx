import { PublicEventPage } from "@/components/venue/PublicEventPage";
import { requirePublicEvent } from "@/services/events/requirePublicEvent";
export default async function SponsorsRoute({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = await params;
  return <PublicEventPage slug={await requirePublicEvent(resolvedParams.slug)} />; }
