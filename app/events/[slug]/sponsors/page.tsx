import { publicEventTabTitle } from "@/services/events/publicEventTabTitle";
import { PublicEventPage } from "@/components/venue/PublicEventPage";
import { requirePublicEvent } from "@/services/events/requirePublicEvent";
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return publicEventTabTitle((await params).slug, "Sponsors");
}

export default async function SponsorsRoute({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = await params;
  return <PublicEventPage slug={await requirePublicEvent(resolvedParams.slug)} section="sponsors" />; }
