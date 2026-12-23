import { NextResponse } from "next/server";
import { safeLocalPath } from "@/lib/security/safeLocalPath";
import { recordAnalyticsEvent } from "@/services/analytics/analyticsEventService";
import { redeemReturnToken } from "@/services/attendees/attendeeReturnService";

/**
 * The link in the "bring my registration to this device" email. GET, because it is opened from an
 * inbox. A good token creates the low-assurance `email_restored` session on THIS browser and lands
 * in the lobby; anything else (edited, expired, a key or store that is down) creates nothing and
 * lands on the plain lobby, which offers the way back again.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") || "";
  const outcome = await redeemReturnToken({ token }).catch(() => ({ status: "refused" as const, reason: "store_down" as const }));
  const eventId = token.split(".")[0] || "";
  const room = /^[A-Za-z0-9_:-]{1,120}$/.test(eventId) ? safeLocalPath(`/venue/${eventId}/lobby`, "/") : "/";

  if (outcome.status !== "restored") {
    const refused = NextResponse.redirect(new URL(room, url.origin), 303);
    refused.headers.set("Cache-Control", "no-store");
    refused.headers.set("Referrer-Policy", "no-referrer");
    return refused;
  }

  await recordAnalyticsEvent({
    eventId: outcome.profile.eventId,
    kind: "registration_restored_on_new_device",
    subjectId: outcome.profile.attendeeId,
    // No address, no name: the fact of a return.
    metadata: { assurance: "email_restored" },
  }).catch(() => undefined);
  const done = NextResponse.redirect(new URL(safeLocalPath(`/venue/${outcome.profile.eventId}/lobby?returned=1`, "/"), url.origin), 303);
  done.headers.set("Cache-Control", "no-store");
  done.headers.set("Referrer-Policy", "no-referrer");
  return done;
}
