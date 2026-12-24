import { zonedLocalToIso } from "@/services/events/eventRepository";
import type { MilesAskOwner, MilesAskTopic, MilesAskerRole } from "@/types/miles";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/**
 * Who gets an ask, and by when: the panel's hand-off table as code. The asker's role and the topic
 * they picked decide it; nothing reads meaning into what they typed.
 */
type HandoffEvent = Pick<RuntimeEventRecord, "clientSlug" | "startAt" | "endAt" | "timezone" | "status">;

/** West Peek's own events (Rooms, TLC, Workshops) carry the house's client slug; a client's event carries theirs. */
export function isWestPeekOwnEvent(event: Pick<RuntimeEventRecord, "clientSlug">) {
  return event.clientSlug === "west-peek";
}

export function ownerFor(role: MilesAskerRole, topic: MilesAskTopic, event: Pick<RuntimeEventRecord, "clientSlug">): MilesAskOwner {
  if (topic === "legal") return "sequoia";
  if (role !== "sponsor" && role !== "client") return "host";
  if (topic === "broken") return "scooter";
  return role === "sponsor" && isWestPeekOwnEvent(event) ? "sequoia" : "scooter";
}

export const OWNER_NAMES: Record<MilesAskOwner, string> = { scooter: "Scooter", sequoia: "Sequoia", host: "the event's host" };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** From an hour before the start to an hour after the end, the crew is at their desks. */
const SHOW_WINDOW = HOUR;
export const SHOW_REPLY_MINUTES = 10;
/** Outside a show: the next working noon that is at least this far away. */
const MIN_NOTICE = 4 * HOUR;

function safeZone(zone: string) {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return zone; } catch { return "America/New_York"; }
}

export function inShowWindow(event: Pick<HandoffEvent, "startAt" | "endAt">, now: number) {
  return now >= new Date(event.startAt).getTime() - SHOW_WINDOW && now <= new Date(event.endAt).getTime() + SHOW_WINDOW;
}

/**
 * The time the asker is told. During the show: ten minutes, rounded up to the next five. Otherwise
 * the next weekday noon in the event's own zone, at least four hours away, and never later than an
 * hour before the doors (but always at least half an hour from now).
 */
export function replyByFor(event: HandoffEvent, now: number = Date.now()): string {
  if (inShowWindow(event, now)) return new Date(Math.ceil((now + SHOW_REPLY_MINUTES * MINUTE) / (5 * MINUTE)) * 5 * MINUTE).toISOString();
  const zone = safeZone(event.timezone);
  let noon = now + 24 * HOUR;
  for (let day = 0; day < 8; day += 1) {
    const at = new Date(now + day * 24 * HOUR);
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
    const candidate = new Date(zonedLocalToIso(`${parts}T12:00`, zone)).getTime();
    const weekday = new Intl.DateTimeFormat("en", { timeZone: zone, weekday: "short" }).format(new Date(candidate));
    if (weekday === "Sat" || weekday === "Sun" || candidate - now < MIN_NOTICE) continue;
    noon = candidate;
    break;
  }
  const doors = new Date(event.startAt).getTime() - SHOW_WINDOW;
  if (doors > now && doors < noon) return new Date(Math.max(doors, now + 30 * MINUTE)).toISOString();
  return new Date(noon).toISOString();
}

/** "3:15 PM EST today" / "12:00 PM EST on Thu, Dec 24": the zone is always named, the day always said. */
export function replyByLabel(iso: string, timezone: string, now: number = Date.now()): string {
  const zone = safeZone(timezone);
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(at);
  const day = (value: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric" }).format(value);
  return day(at) === day(new Date(now)) ? `${time} today` : `${time} on ${day(at)}`;
}

/** The same moment in Spanish: "hoy, 15:15 EST" / "viernes, 25 de diciembre, 12:00 EST". */
export function replyByLabelEs(iso: string, timezone: string, now: number = Date.now()): string {
  const zone = safeZone(timezone);
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat("es-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  const short = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", timeZoneName: "short" }).format(at).split(" ").pop();
  const day = (value: Date) => new Intl.DateTimeFormat("es-US", { timeZone: zone, weekday: "long", month: "long", day: "numeric" }).format(value);
  return `${day(at) === day(new Date(now)) ? "hoy" : day(at)}, ${time} ${short}`;
}
