import { NextResponse } from "next/server";
import { requireLiveEventControlAccessForRequest } from "@/lib/auth/liveControlRequestGuard";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";
import { readV5AccessCookie } from "@/lib/auth/productionAccess";
import { getEnv, getV5AccessCookieNames, getV5AccessCookieSecret } from "@/lib/env";
import { cookies } from "next/headers";
import { markEventIds } from "@/services/run-of-show/eventShow";
import { getCurrentGuestIdentity } from "@/services/guests/guestIdentityService";
import { getShowClockSnapshot } from "@/services/run-of-show/showClockService";

export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store" };

/** A crew-lite special guest of THIS event (the view-only crew login) may watch the clock. */
async function isCrewLiteOfEvent(eventId: string) {
  try {
    const env = getEnv();
    const cookie = await readV5AccessCookie((await cookies()).get(getV5AccessCookieNames(env).specialGuestCookieName)?.value, getV5AccessCookieSecret(env));
    return cookie?.kind === "special_guest" && cookie.role === "crew_lite" && markEventIds(eventId).includes(cookie.eventId);
  } catch {
    return false;
  }
}

/**
 * The show clock every speaker, green room and crew screen polls (~5s). Readable by the event's
 * speakers (their own speaker cookie), by a view-only crew-lite guest of the event, by a signed-in workspace person (producer, admin: the same
 * people the press action lets in) and by owner, operator or crew. Attendees and anonymous
 * callers get 403: the clock is for the people running the show. It only reads; the one thing that
 * moves it is a crew press (lib/actions/showClockActions.ts).
 *
 * A store that cannot be read is a 503, never an "idle" clock: the browser keeps counting from
 * the last good copy and says it is reconnecting.
 */
export async function GET(request: Request) {
  const eventId = new URL(request.url).searchParams.get("eventId") || "";
  if (!eventId || eventId.length > 120) return NextResponse.json({ ok: false, error: "eventId is required." }, { status: 400, headers: HEADERS });
  const speaker = await getCurrentGuestIdentity(eventId, "speaker").catch(() => undefined);
  const person = speaker ? null : await getWorkspaceActor().catch(() => null);
  if (!speaker && !person && !(await isCrewLiteOfEvent(eventId))) {
    const control = await requireLiveEventControlAccessForRequest(eventId).catch(() => ({ ok: false as const }));
    if (!control.ok) return NextResponse.json({ ok: false, error: "Speaker identity or crew access required." }, { status: 403, headers: HEADERS });
  }
  try {
    return NextResponse.json({ ok: true, clock: await getShowClockSnapshot(eventId) }, { headers: HEADERS });
  } catch {
    return NextResponse.json({ ok: false, error: "The show clock could not be read." }, { status: 503, headers: HEADERS });
  }
}
