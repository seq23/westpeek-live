import { NextResponse } from "next/server";
import { recordAnalyticsEvent, recordAttendeeSeen } from "@/services/analytics/analyticsEventService";
import { getCurrentAttendeeSession } from "@/services/attendees/attendeeSessionService";
import { requestIpHash, takeGateAttempt } from "@/services/access/gateAttemptLimiter";
import { findEventRecord } from "@/services/events/eventRepository";
import { isSameSiteRequest } from "@/lib/security/sameSiteRequest";
import { venueGateFor } from "@/services/venue/venueStateGate";
import type { V4AnalyticsEvent } from "@/types/v4";

/**
 * The page beacon (components/analytics/AnalyticsBeacon.tsx). It used to take any JSON from anyone
 * and write it against any event id, so a script or another site could fill an event's numbers
 * with made-up joins. Now, in order:
 *   1. same-origin only: the browser's own Sec-Fetch-Site / Origin must say this site;
 *   2. a small JSON body of a known shape (kind from the five the pages send, a short subject id,
 *      a few short primitive metadata values);
 *   3. a real caller: a live attendee session for that event, or an anonymous viewer of an event
 *      that is open right now (the same rule the watch-only video token uses);
 *   4. a rate limit (per session, or per address for an anonymous viewer). Unsure = refused.
 */
const BEACON_KINDS: V4AnalyticsEvent["kind"][] = [
  "attendee_joined_lobby",
  "attendee_joined_session",
  "attendee_visited_sponsor_booth",
  "replay_watched",
  "networking_joined",
];
const MAX_BODY_CHARS = 2000;
const ID_PATTERN = /^[A-Za-z0-9_:.-]{1,80}$/;
const KEY_PATTERN = /^[A-Za-z0-9_]{1,40}$/;
const MAX_METADATA_KEYS = 5;
const MAX_METADATA_TEXT = 100;

function refuse(status: number, error: string, headers?: Record<string, string>) {
  return NextResponse.json({ ok: false, error }, { status, headers });
}

function cleanMetadata(value: unknown): Record<string, string | number | boolean> | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_METADATA_KEYS) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, item] of entries) {
    if (!KEY_PATTERN.test(key)) return null;
    if (typeof item === "string") {
      if (item.length > MAX_METADATA_TEXT) return null;
      out[key] = item;
    } else if (typeof item === "number") {
      if (!Number.isFinite(item)) return null;
      out[key] = item;
    } else if (typeof item === "boolean") {
      out[key] = item;
    } else return null;
  }
  return out;
}

export async function POST(request: Request) {
  if (!isSameSiteRequest(request)) return refuse(403, "Not allowed.");
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return refuse(415, "Send JSON.");
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_CHARS) return refuse(413, "Too large.");
  const text = await request.text().catch(() => "");
  if (!text || text.length > MAX_BODY_CHARS) return refuse(text ? 413 : 400, text ? "Too large." : "Invalid analytics event.");
  let body: Partial<Record<keyof V4AnalyticsEvent, unknown>>;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed;
  } catch {
    return refuse(400, "Invalid analytics event.");
  }
  const { eventId, kind, subjectId } = body;
  if (typeof eventId !== "string" || !ID_PATTERN.test(eventId)) return refuse(400, "Invalid analytics event.");
  if (typeof kind !== "string" || !BEACON_KINDS.includes(kind as V4AnalyticsEvent["kind"])) return refuse(400, "Invalid analytics event.");
  if (subjectId !== undefined && (typeof subjectId !== "string" || !ID_PATTERN.test(subjectId))) return refuse(400, "Invalid analytics event.");
  const metadata = cleanMetadata(body.metadata);
  if (metadata === null) return refuse(400, "Invalid analytics event.");

  const session = await getCurrentAttendeeSession(eventId);
  let gateKey: { ip?: string; scope: string };
  if (session) {
    gateKey = { ip: session.sessionId, scope: kind };
  } else {
    let event: Awaited<ReturnType<typeof findEventRecord>>;
    try {
      event = await findEventRecord(eventId);
    } catch {
      return refuse(503, "Try again in a moment.");
    }
    if (!event || event.id !== eventId) return refuse(404, "No such event.");
    if (venueGateFor({ status: event.status, surface: kind === "replay_watched" ? "replay" : "other" }) !== "open") return refuse(403, "Not allowed.");
    const { ip } = await requestIpHash(request);
    gateKey = { ip, scope: event.id };
  }
  const gate = await takeGateAttempt({ ...gateKey, gate: "analytics_beacon" });
  if (!gate.allowed) {
    return gate.reason === "too_many" ? refuse(429, "Slow down.", { "Retry-After": String(gate.retryInSeconds) }) : refuse(503, "Try again in a moment.");
  }

  const event = await recordAnalyticsEvent({
    eventId,
    kind: kind as V4AnalyticsEvent["kind"],
    subjectId: subjectId as string | undefined,
    metadata,
  });
  // A replay watched later is not coming in to the event.
  if (session && !session.lastSeenAt && kind !== "replay_watched") await recordAttendeeSeen(eventId, session.sessionId);
  return NextResponse.json({ ok: true, id: event.id });
}
