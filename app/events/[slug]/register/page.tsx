import { publicEventTabTitle } from "@/services/events/publicEventTabTitle";
import { LegalFooter } from "@/components/legal/LegalFooter";
import { EventRegistration } from "@/components/venue/PublicEventPage";
import { isLinkFreeField } from "@/lib/forms/linkFreeField";
import { requirePublicEvent } from "@/services/events/requirePublicEvent";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return publicEventTabTitle((await params).slug, "Register");
}

export default async function RegisterRoute({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<{ wait?: string; sent?: string; link?: string }> }) {
  const resolvedParams = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const slug = await requirePublicEvent(resolvedParams.slug);
  const waitSeconds = Number(resolvedSearchParams?.wait) > 0 ? Math.min(Number(resolvedSearchParams?.wait), 3600) : undefined;
  return (
    <>
      <EventRegistration slug={slug} waitSeconds={waitSeconds} linkSent={resolvedSearchParams?.sent === "1"} linkRefused={isLinkFreeField(resolvedSearchParams?.link) ? resolvedSearchParams.link : undefined} />
      <LegalFooter variant="standard" />
    </>
  );
}
