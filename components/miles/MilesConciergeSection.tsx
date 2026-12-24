import { MilesConcierge } from "@/components/miles/MilesConcierge";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { resolveMilesAsker } from "@/services/miles/asker";
import { lastAskElsewhere } from "@/services/miles/clientMemory";
import { typedChatOn } from "@/services/miles/chat";
import { geminiKeySet } from "@/services/miles/chatModels";
import { listAsksFor, toAskView } from "@/services/miles/concierge";
import type { MilesSurface } from "@/types/miles";

/** The concierge with the asker's own earlier asks already on it, so a reload loses nothing. */
export async function MilesConciergeSection({ eventId, surface, collapsed, preview = false }: { eventId: string; surface: MilesSurface; collapsed?: boolean; preview?: boolean }) {
  const [event, asker] = await Promise.all([ensureRuntimeEvent(eventId), preview ? undefined : resolveMilesAsker(eventId, surface)]);
  if (!event) return null;
  const typed = typedChatOn(event);
  // Speakers and crew get Miles for typed questions; where those are off, their pages stay as they were.
  if (!typed && (surface === "speaker" || surface === "crew")) return null;
  const asks = asker ? (await listAsksFor(eventId, asker).catch(() => [])).slice(0, 10).map((ticket) => toAskView(ticket, event.timezone)) : [];
  // Only for someone holding this client's own link, never for staff or a preview.
  const lastAsk = asker?.role === "client" ? await lastAskElsewhere(event).catch(() => undefined) : undefined;
  const readOnlyReason = preview
    ? "This is a preview, so the buttons are off."
    : !asker && surface !== "venue" ? `You are not signed in as this event's ${surface === "crew" ? "crew" : surface}, so Miles is off here.` : undefined;
  return <MilesConcierge eventId={eventId} surface={surface} initialAsks={asks} collapsed={collapsed} typed={typed} googleBackup={geminiKeySet()} readOnlyReason={readOnlyReason} lastAsk={lastAsk} />;
}
