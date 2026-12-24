import { cookieSecure } from "@/lib/auth/cookieSecure";
import { cookies } from "next/headers";
import { getCurrentAttendeeIdentity } from "@/services/attendees/attendeeSessionService";
import { getCurrentGuestIdentity, getCurrentSpecialGuestAccess } from "@/services/guests/guestIdentityService";
import type { MilesAsker } from "@/services/miles/concierge";
import type { MilesSurface } from "@/types/miles";

/** This browser's own random key, for someone who has not registered. It holds no personal detail. */
export const MILES_VISITOR_COOKIE = "wpl_miles_visitor";
const VISITOR_KEY = /^visitor-[0-9a-f-]{36}$/;

export function isMilesSurface(value: string): value is MilesSurface {
  return value === "venue" || value === "sponsor" || value === "client";
}

/**
 * Who is asking, from the signed cookies alone; the page only says which door it is. Undefined means
 * nobody Miles can answer here: a sponsor who has not said who they are yet, or staff looking at a
 * sponsor's or client's page.
 */
export async function resolveMilesAsker(eventId: string, surface: MilesSurface): Promise<MilesAsker | undefined> {
  if (surface === "sponsor") {
    if ((await getCurrentSpecialGuestAccess(eventId))?.role !== "sponsor") return undefined;
    const sponsor = await getCurrentGuestIdentity(eventId, "sponsor");
    return sponsor ? { role: "sponsor", key: sponsor.guestId, name: [sponsor.name, sponsor.company].filter(Boolean).join(", ") } : undefined;
  }
  if (surface === "client") {
    if ((await getCurrentSpecialGuestAccess(eventId))?.role !== "client") return undefined;
    // Everyone on the client's team holds one code and shares one portal, so they share its asks.
    return { role: "client", key: `client-${eventId}`, name: (await getCurrentGuestIdentity(eventId, "client"))?.name };
  }
  const attendee = await getCurrentAttendeeIdentity(eventId);
  if (attendee) return { role: "attendee", key: attendee.attendeeId, name: [attendee.displayName, attendee.company].filter(Boolean).join(", ") };
  const vip = await getCurrentGuestIdentity(eventId, "vip");
  if (vip) return { role: "vip", key: vip.guestId, name: vip.name };
  const visitor = (await cookies()).get(MILES_VISITOR_COOKIE)?.value;
  return visitor && VISITOR_KEY.test(visitor) ? { role: "visitor", key: visitor } : undefined;
}

/** Give an unregistered browser its key. Server actions only: a page render cannot set a cookie. */
export async function mintVisitor(): Promise<MilesAsker> {
  const key = `visitor-${crypto.randomUUID()}`;
  (await cookies()).set(MILES_VISITOR_COOKIE, key, { httpOnly: true, sameSite: "lax", secure: cookieSecure(), path: "/", maxAge: 14 * 24 * 60 * 60 });
  return { role: "visitor", key };
}
