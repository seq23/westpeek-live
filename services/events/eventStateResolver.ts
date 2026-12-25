import { findEventIndexRecord, getAttendeeConfig, getEventConfig, getEventConfigPackage, isDemonstrationEvent, isSampleEvent } from "@/services/events/eventConfigRepository";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { findSupersededCode } from "@/services/events/supersededCodeService";
import { displayCode } from "@/lib/access/accessCodes";
import type { EventStatus } from "@/types/core";
import type { V4JoinResolution, V4PublicEventState } from "@/types/v4";

type ConfigStatus = EventStatus | "ready_for_review" | "approved";

export function mapEventStatusToPublicState(status: ConfigStatus): V4PublicEventState {
  if (status === "draft" || status === "ready_for_review" || status === "approved") return "draft";
  if (status === "registration_open") return "open";
  if (status === "pre_event" || status === "published") return "upcoming";
  if (status === "live") return "live";
  if (status === "ended" || status === "replay_available") return "ended";
  return "archived";
}

/** A sample agenda gives some sessions a start and no end. Such a session is over a day after it started. */
const UNTIMED_SAMPLE_SESSION_MS = 24 * 60 * 60 * 1000;

/**
 * The state a public page shows. A real event's is the one its owner set. A sample event's files carry
 * fixed dates that nobody moves on, so once its last session is over it reads as ended: it offered
 * Register six months after its day. The demonstration restarts its own clock and is never past.
 */
export function publicEventState(slug: string, now: number = Date.now()): V4PublicEventState {
  const config = getEventConfigPackage(slug);
  const stored = mapEventStatusToPublicState(config.event.state as ConfigStatus);
  if (stored === "draft" || stored === "archived" || stored === "ended") return stored;
  if (!isSampleEvent(slug) || isDemonstrationEvent(slug)) return stored;
  const ends = config.agenda.sessions
    .map((session) => (session.endsAt ? Date.parse(session.endsAt) : Date.parse(session.startsAt) + UNTIMED_SAMPLE_SESSION_MS))
    .filter(Number.isFinite);
  return ends.length && Math.max(...ends) <= now ? "ended" : stored;
}

/**
 * Synchronous resolution against whatever is already hydrated (seed JSON plus
 * any runtime event a caller has ensured). Prefer `resolveEventJoinCode`, which
 * hydrates the runtime store first.
 */
export function resolveHydratedEventJoinCode(rawCode: string | undefined): V4JoinResolution {
  const code = rawCode?.trim().toLowerCase();
  if (!code) return { ok: false, reason: "missing_code", message: "Enter the event code from your invitation." };

  const indexRecord = findEventIndexRecord(code);
  if (!indexRecord) return { ok: false, reason: "invalid_code", message: "We could not find an event for that code. Codes look like wpl-xxxxxx — the prefix and hyphen are optional, but every character of the six after it counts. Check it against the invitation and try again." };

  const event = getEventConfig(indexRecord.slug);
  const attendee = getAttendeeConfig(indexRecord.slug);
  if (!event) return { ok: false, reason: "invalid_code", message: "This event is not configured for public access yet." };

  const publicState = mapEventStatusToPublicState((indexRecord.status || event.state) as ConfigStatus);
  if (publicState === "draft") {
    return { ok: false, eventId: event.id, eventSlug: event.slug, eventName: event.name, publicState, reason: "not_public", message: "This event is not publicly open yet." };
  }
  if (publicState === "archived") {
    return { ok: false, eventId: event.id, eventSlug: event.slug, eventName: event.name, publicState, reason: "archived", message: "This event is archived and no longer publicly available." };
  }

  // LIVE MEANS THE STAGE. A join link sent mid-show (Scooter's workshop, 16 Sep 2026) landed
  // people in the lobby, where the stream is one more click away that a newcomer does not know to
  // make. When the event is live the join lands on the stage; the lobby is one tap back.
  const destination = publicState === "live"
    ? `/venue/${event.id}/stage`
    : publicState === "ended"
      ? `/venue/${event.id}/replay`
      : `/events/${event.slug}`;

  return {
    ok: true,
    eventId: event.id,
    eventSlug: event.slug,
    eventName: event.name,
    publicState,
    destination,
    message: publicState === "ended" ? "Event ended. Replay access is available." : "Event found.",
  };
}

/** Runtime store first (D1 in production, file store locally), compiled seed JSON second. */
export async function resolveEventJoinCode(rawCode: string | undefined): Promise<V4JoinResolution> {
  const code = rawCode?.trim().toLowerCase();
  // A typed code may be mangled (no prefix, capitals, a space); the record found tells us the real
  // code, and the hydrated lookup must use THAT, not what was typed.
  const runtime = code ? await ensureRuntimeEvent(code) : undefined;
  const direct = resolveHydratedEventJoinCode(runtime?.joinCode ?? code);
  if (!code || direct.reason !== "invalid_code") return direct;

  // Only now, on a genuine miss: is this a code the event used to answer to? An event code is an
  // invitation, not a credential — when we changed it we broke a link somebody else had already
  // sent, so the holder is taken to their event and told once that the code moved. A current code
  // always wins; the history is never consulted while a live event still answers.
  const superseded = await findSupersededCode(code);
  if (!superseded || superseded.record.field !== "join") return direct;
  await ensureRuntimeEvent(superseded.event.id);
  return { ...resolveHydratedEventJoinCode(superseded.event.joinCode), supersededCode: displayCode(superseded.record.code) };
}
