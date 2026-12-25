import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { guestAccessStale } from "@/services/events/accessCodeService";
import { holdsMasterKey } from "@/lib/auth/ownerNeverEntersACode";
import { requireEventRecord } from "@/services/events/requirePublicEvent";

export default async function ClientEventLayout({ children, params }: { children: ReactNode; params: Promise<{ clientSlug: string; eventId: string }> }) {
  const resolved = await params;
  // A link that matches no event answers 404 here.
  const { id: eventId } = await requireEventRecord(resolved.eventId);
  // The client code was changed since this cookie was minted: back to the gate for the new link.
  // An owner or operator holding the master key is never sent there: they never enter a code.
  if (!(await holdsMasterKey(eventId))) {
    const stale = await guestAccessStale(eventId);
    if (stale) redirect(`/production-access/special-guest?error=${stale}`);
  }
  return <>{children}</>;
}
