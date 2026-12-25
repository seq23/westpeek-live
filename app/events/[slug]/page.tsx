import { publicEventTabTitle } from "@/services/events/publicEventTabTitle";
import { PublicEventPage } from "@/components/venue/PublicEventPage";
import { requirePublicEvent } from "@/services/events/requirePublicEvent";
import { SupersededCodeNotice } from "@/components/access/SupersededCodeNotice";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return publicEventTabTitle((await params).slug);
}

export default async function PublicEventRoute({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<{ codeChanged?: string }> }) {
  const resolvedParams = await params;
  const query = searchParams ? await searchParams : undefined;
  const slug = await requirePublicEvent(resolvedParams.slug);
  return (
    <>
      {query?.codeChanged ? <div className="mx-auto max-w-5xl px-5 pt-6 sm:px-8"><SupersededCodeNotice oldCode={query.codeChanged} /></div> : null}
      <PublicEventPage slug={slug} />
    </>
  );
}
