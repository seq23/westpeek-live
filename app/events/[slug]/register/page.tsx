import { LegalFooter } from "@/components/legal/LegalFooter";
import { EventRegistration } from "@/components/venue/PublicEventPage";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";

export default async function RegisterRoute({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<{ wait?: string; sent?: string }> }) {
  const resolvedParams = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  await ensureRuntimeEvent(resolvedParams.slug);
  const waitSeconds = Number(resolvedSearchParams?.wait) > 0 ? Math.min(Number(resolvedSearchParams?.wait), 3600) : undefined;
  return (
    <>
      <EventRegistration slug={resolvedParams.slug} waitSeconds={waitSeconds} linkSent={resolvedSearchParams?.sent === "1"} />
      <LegalFooter variant="standard" />
    </>
  );
}
