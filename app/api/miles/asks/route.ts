import { NextResponse } from "next/server";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { isMilesSurface, resolveMilesAsker } from "@/services/miles/asker";
import { listAsksFor, toAskView } from "@/services/miles/concierge";

export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store" };

/**
 * The caller's own asks on one event, polled by the concierge while one is waiting for an answer.
 * Who the caller is comes from the signed cookies; nobody is told that anyone else has asked anything.
 */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const eventId = query.get("eventId") || "";
  const surface = query.get("surface") || "";
  if (!eventId || eventId.length > 120 || !isMilesSurface(surface)) return NextResponse.json({ ok: false, error: "eventId and surface are required." }, { status: 400, headers: HEADERS });
  try {
    const asker = await resolveMilesAsker(eventId, surface);
    if (!asker) return NextResponse.json({ ok: true, asks: [] }, { headers: HEADERS });
    const event = await ensureRuntimeEvent(eventId);
    if (!event) return NextResponse.json({ ok: false, error: "No such event." }, { status: 404, headers: HEADERS });
    return NextResponse.json({ ok: true, asks: (await listAsksFor(eventId, asker)).slice(0, 10).map((ticket) => toAskView(ticket, event.timezone)) }, { headers: HEADERS });
  } catch {
    return NextResponse.json({ ok: false, error: "Your asks could not be read." }, { status: 503, headers: HEADERS });
  }
}
