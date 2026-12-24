import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { refusedState, RETURN_LINK_COOKIE, type ReturnLinkState } from "@/lib/security/returnLink";
import { safeLocalPath } from "@/lib/security/safeLocalPath";
import { recordAnalyticsEvent } from "@/services/analytics/analyticsEventService";
import { inspectReturnToken, redeemReturnToken, RETURN_LINK_MINUTES } from "@/services/attendees/attendeeReturnService";

/**
 * The link in the "bring my registration to this device" email.
 *
 * GET (opened from an inbox, or by a mail scanner before that) uses nothing up: it keeps the token in a
 * cookie only this site's own pages can send back, and lands on the lobby with one button.
 * POST (that button) uses the link up and creates the low-assurance `email_restored` session on THIS
 * browser. Anything else (edited, expired, used, a key or store that is down) creates nothing and the
 * lobby says which.
 */
function lobby(request: Request, token: string, query: Record<string, string>) {
  const eventId = token.split(".")[0] || "";
  const room = /^[A-Za-z0-9_:-]{1,120}$/.test(eventId) ? safeLocalPath(`/venue/${eventId}/lobby`, "/") : "/";
  const target = new URL(room, new URL(request.url).origin);
  if (room !== "/") for (const [name, value] of Object.entries(query)) target.searchParams.set(name, value);
  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

const refused = (request: Request, token: string, state: ReturnLinkState) => lobby(request, token, { returnLink: state });

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const verdict = await inspectReturnToken(token).catch(() => ({ ok: false as const, reason: "store_down" }));
  if (!verdict.ok) return refused(request, token, refusedState(verdict.reason));
  const response = lobby(request, token, { returnLink: "open" });
  response.cookies.set(RETURN_LINK_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: RETURN_LINK_MINUTES * 60 });
  return response;
}

export async function POST(request: Request) {
  const jar = await cookies();
  const token = jar.get(RETURN_LINK_COOKIE)?.value || "";
  // No cookie (another browser, cookies off, a form sent from another site): nothing to check.
  if (!token) {
    const form = await request.formData().catch(() => undefined);
    return refused(request, String(form?.get("eventId") || ""), "bad");
  }
  const outcome = await redeemReturnToken({ token }).catch(() => ({ status: "refused" as const, reason: "store_down" as const }));

  if (outcome.status !== "restored") return refused(request, token, refusedState(outcome.reason));

  await recordAnalyticsEvent({
    eventId: outcome.profile.eventId,
    kind: "registration_restored_on_new_device",
    subjectId: outcome.profile.attendeeId,
    // No address, no name: the fact of a return.
    metadata: { assurance: "email_restored" },
  }).catch(() => undefined);
  const done = lobby(request, token, { returned: "1" });
  done.cookies.delete(RETURN_LINK_COOKIE);
  return done;
}
