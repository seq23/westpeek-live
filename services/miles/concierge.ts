import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { V6SupportRequestRuntimeEvent } from "@/services/runtime/runtimeStore";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { getEventShow, markEventIds, type EventShow } from "@/services/run-of-show/eventShow";
import { rememberAsk } from "@/services/miles/clientMemory";
import { getSponsorPackage } from "@/services/miles/sponsorPackage";
import { saysMoney } from "@/services/miles/moneyGuard";
import { OWNER_NAMES, ownerFor, replyByFor, replyByLabel } from "@/services/miles/handoff";
import { MAX_NOTE_LENGTH, MILES_BUTTONS, MILES_TOPICS } from "@/services/miles/voice";
import type { MilesAskOwner, MilesAskTopic, MilesAskView, MilesAskerRole, MilesButton, MilesMessage } from "@/types/miles";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/**
 * The button concierge. Four buttons, no model: each answer is built from this one event's rows, so
 * Miles cannot say anything that is not already written down. "Talk to a person" opens a ticket for
 * a named owner with a stated reply-by time (services/miles/handoff.ts). There is no code path here
 * that writes a price, a package or a schedule.
 */
export interface MilesAsker {
  role: MilesAskerRole;
  /** Attendee id, guest id, or this browser's random key. One asker never reads another's asks. */
  key: string;
  name?: string;
}

export interface MilesLink { label: string; href: string }
export type MilesAnswer =
  | { ok: true; reply: string; link?: MilesLink; ask?: MilesAskView; /** The ticket, when this press opened one: the caller raises the alert. */ opened?: V6SupportRequestRuntimeEvent }
  | { ok: false; error: string };

export interface MilesPress {
  eventId: string;
  button: string;
  note?: string;
  topic?: string;
  /** The browser's retry key: the same key twice is one ask. */
  key: string;
}

export const OPEN_ASKS_PER_ASKER = 3;
/** People who never registered share one ceiling per event, so a script cannot bury the crew. */
export const OPEN_VISITOR_ASKS_PER_EVENT = 40;
export const PRESSES_PER_MINUTE = 20;
const KEY = /^[a-z0-9-]{8,64}$/;

const isOver = (event: RuntimeEventRecord) => event.status === "ended" || event.status === "replay_available" || event.status === "archived";

function clockLabel(iso: string, zone: string) {
  const options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
  try { return new Intl.DateTimeFormat("en-US", { ...options, timeZone: zone }).format(new Date(iso)); } catch { return new Intl.DateTimeFormat("en-US", options).format(new Date(iso)); }
}

function until(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 90) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

export function answerStart(event: RuntimeEventRecord, show: EventShow, now: number): string {
  const start = new Date(event.startAt).getTime();
  if (isOver(event)) return `${event.name} is over. It started ${clockLabel(event.startAt, event.timezone)}.`;
  if (show.current && (show.current.decidedBy === "mark" || start <= now)) {
    const behind = show.delay ? ` It is running about ${show.delay.minutes} minutes behind.` : "";
    return `${event.name} has started. On now: ${show.current.segment.title}.${show.next ? ` Next: ${show.next.segment.title}.` : ""}${behind}`;
  }
  if (start > now) return `${event.name} starts ${clockLabel(event.startAt, event.timezone)}. That is in about ${until(start - now)}.`;
  if (show.next) return `${event.name} was scheduled for ${clockLabel(event.startAt, event.timezone)}. Next up: ${show.next.segment.title}.`;
  return `${event.name} was scheduled for ${clockLabel(event.startAt, event.timezone)}. I don't have anything later on the run of show.`;
}

export function answerJoin(event: RuntimeEventRecord, role: MilesAskerRole, pageEventId: string): { reply: string; link: MilesLink } {
  if (isOver(event)) return { reply: `${event.name} is over. If a replay is up, it is on the replay page.`, link: { label: "Open the replay page", href: `/venue/${pageEventId}/replay` } };
  const stage = { label: "Open the stage", href: `/venue/${pageEventId}/stage` };
  if (role === "sponsor") return { reply: "Your sponsor portal is this page: your booth and your leads are here. To watch the show, open the stage. There is nothing to install.", link: stage };
  if (role === "client") return { reply: "Your client portal is this page. To watch the show the way your audience does, open the stage. There is nothing to install.", link: stage };
  if (role === "visitor" && event.registrationEnabled) return { reply: "Register first, then open the stage. It plays in this browser, so there is nothing to install.", link: { label: "Register", href: `/events/${event.slug}/register` } };
  return { reply: "Open the stage. It plays in this browser, so there is nothing to install.", link: stage };
}

const NO_PACKAGE = "I don't have your signed package on this event, so I won't guess. Tap Talk to a person and they will answer from the signed terms.";

/** Read back word for word or not at all. Text that mentions money is never repeated by Miles. */
export function answerPackage(role: MilesAskerRole, signed: string | undefined): string {
  if (role !== "sponsor" && role !== "client") return "Packages are for this event's sponsors and its client. You don't need one to watch: open the stage and you're in.";
  const text = (signed || "").replace(/\s+/g, " ").trim();
  if (!text || saysMoney(text)) return NO_PACKAGE;
  const said = /[.!?]$/.test(text) ? text : `${text}.`;
  return role === "sponsor"
    ? `Your signed package says: ${said} That's everything in your signed terms. For anything else, tap Talk to a person.`
    : `The scope you confirmed says: ${said} That's everything in it. For anything else, tap Talk to a person.`;
}

async function signedTextFor(event: RuntimeEventRecord, asker: MilesAsker): Promise<string | undefined> {
  if (asker.role === "sponsor") return (await getSponsorPackage(event.id, asker.key))?.text;
  if (asker.role !== "client") return undefined;
  const requests = await getRuntimeStore().listEventRequests(500);
  return requests.find((request) => request.eventId === event.id && (request.state === "confirmed" || request.state === "paid"))?.scopeSummary;
}

function hostOf(show: EventShow) {
  return show.current?.segment.host || show.segments.find((run) => run.segment.host)?.segment.host;
}

export function handoffReply(role: MilesAskerRole, topic: MilesAskTopic, ownerName: string, by: string): string {
  const sent = `I've sent this to ${ownerName}, who will reply here by ${by}.`;
  if (role === "sponsor" || role === "client") {
    if (topic === "broken") return `I'm an AI assistant, so a person is taking this. ${sent}`;
    return `I'm an AI assistant. I can't change the run of show or your package, and I can't agree to any terms. ${sent}`;
  }
  return `I'm Miles, an AI assistant, not a person, so a person will answer this. ${sent}`;
}

export function toAskView(ticket: V6SupportRequestRuntimeEvent, timezone: string, now: number = Date.now()): MilesAskView {
  return {
    id: ticket.id,
    message: ticket.message || ticket.subject,
    ownerName: ticket.ownerName || OWNER_NAMES[ticket.owner || "host"],
    replyByLabel: ticket.replyBy ? replyByLabel(ticket.replyBy, timezone, now) : "",
    answered: ticket.status === "resolved",
    reply: ticket.reply,
    repliedBy: ticket.repliedBy,
  };
}

/**
 * Every ticket of one event, newest first (the demo is stored under both of its names). Throws when unreadable.
 * A form sent marked as a test is on no list anybody works from; only the limit counter asks for it.
 */
export async function listEventAsks(eventId: string, options: { withSiteChecks?: boolean } = {}): Promise<V6SupportRequestRuntimeEvent[]> {
  const store = getRuntimeStore();
  const all = (await Promise.all(markEventIds(eventId).map((id) => store.listSupportRequests(id)))).flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return options.withSiteChecks ? all : all.filter((ticket) => ticket.source !== "site_check");
}

/** One asker's own asks on one event: role AND key must match, so a key from another role opens nothing. */
export async function listAsksFor(eventId: string, asker: Pick<MilesAsker, "role" | "key">): Promise<V6SupportRequestRuntimeEvent[]> {
  return (await listEventAsks(eventId)).filter((ticket) => ticket.askerKey === asker.key && ticket.askerRole === asker.role);
}

export async function pressMiles(press: MilesPress, asker: MilesAsker, now: number = Date.now()): Promise<MilesAnswer> {
  const button = MILES_BUTTONS.find((item) => item.button === press.button)?.button as MilesButton | undefined;
  if (!button) return { ok: false, error: "That is not one of my buttons." };
  if (!KEY.test(press.key)) return { ok: false, error: "That tap did not reach me. Refresh the page and try again." };
  const event = press.eventId && press.eventId.length <= 120 ? await ensureRuntimeEvent(press.eventId) : undefined;
  if (!event) return { ok: false, error: "I can't find this event." };

  const store = getRuntimeStore();
  const recent = await store.countMilesMessagesSince({ eventId: press.eventId, askerKey: asker.key, since: new Date(now - 60_000).toISOString() });
  if (recent >= PRESSES_PER_MINUTE) return { ok: false, error: "That's a lot of taps. Give me a minute, then try again." };

  const show = await getEventShow(event.id, now);
  const log = (reply: string, extra: Partial<MilesMessage> = {}): MilesMessage => ({ id: `mm-${press.eventId}-${press.key}`, eventId: press.eventId, clientSlug: event.clientSlug, askerRole: asker.role, askerKey: asker.key, button, reply, createdAt: new Date(now).toISOString(), ...extra });

  if (button !== "person") {
    const joined = button === "join" ? answerJoin(event, asker.role, press.eventId) : undefined;
    const reply = joined?.reply ?? (button === "start_time" ? answerStart(event, show, now) : answerPackage(asker.role, await signedTextFor(event, asker)));
    // Logged before it is said: an answer that cannot be written down is not given.
    await store.appendMilesMessage(log(reply));
    return { ok: true, reply, link: joined?.link };
  }

  const topic = MILES_TOPICS.find((item) => item.topic === press.topic)?.topic || "question";
  const note = String(press.note || "").replace(/[^\S\n]+/g, " ").trim().slice(0, MAX_NOTE_LENGTH);
  if (!note) return { ok: false, error: "Tell them what you need in a few words, so they can answer the first time." };

  const ticketId = `miles-${press.eventId}-${press.key}`;
  const asks = await listEventAsks(press.eventId);
  const replyFor = (ticket: V6SupportRequestRuntimeEvent) => handoffReply(asker.role, ticket.topic || topic, ticket.ownerName || OWNER_NAMES.host, replyByLabel(ticket.replyBy || "", event.timezone, now));
  const already = asks.find((ticket) => ticket.id === ticketId);
  if (already) {
    if (already.askerKey !== asker.key) return { ok: false, error: "That tap did not reach me. Refresh the page and try again." };
    return { ok: true, reply: replyFor(already), ask: toAskView(already, event.timezone, now) };
  }
  const open = asks.filter((ticket) => ticket.status !== "resolved");
  if (open.filter((ticket) => ticket.askerKey === asker.key).length >= OPEN_ASKS_PER_ASKER) return { ok: false, error: `You have ${OPEN_ASKS_PER_ASKER} asks waiting for an answer. A person has them; their replies show up here.` };
  if (asker.role === "visitor" && open.filter((ticket) => ticket.askerRole === "visitor").length >= OPEN_VISITOR_ASKS_PER_EVENT) return { ok: false, error: "The team has a lot of asks right now. Register for the event, or email info@westpeek.ventures." };

  const owner: MilesAskOwner = ownerFor(asker.role, topic, event);
  const host = owner === "host" ? hostOf(show) : undefined;
  const ticket: V6SupportRequestRuntimeEvent = {
    id: ticketId,
    eventId: press.eventId,
    attendeeId: asker.role === "attendee" ? asker.key : undefined,
    subject: note.replace(/\s+/g, " ").slice(0, 120),
    status: "open",
    createdAt: new Date(now).toISOString(),
    source: "miles",
    askerRole: asker.role,
    askerKey: asker.key,
    askerName: asker.name,
    topic,
    message: note,
    owner,
    ownerName: host ? `${host}, the event's host` : OWNER_NAMES[owner],
    replyBy: replyByFor(event, now),
  };
  await store.appendSupportRequest(ticket);
  const reply = replyFor(ticket);
  // The ticket is what matters now: a person has it. A log line that fails is reported, not a refusal.
  await store.appendMilesMessage(log(reply, { note, ticketId })).catch((error) => console.error(`[miles] message log failed for ${ticketId}: ${error instanceof Error ? error.message : String(error)}`));
  await rememberAsk(ticket, event).catch((error) => console.error(`[miles] client memory failed for ${ticketId}: ${error instanceof Error ? error.message : String(error)}`));
  return { ok: true, reply, ask: toAskView(ticket, event.timezone, now), opened: ticket };
}

export const MAX_REPLY_LENGTH = 1000;

/** A person's answer. It is shown to the asker as that person's words, never as Miles's. */
export async function answerAsk(input: { eventId: string; ticketId: string; reply: string; repliedBy: string }, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const reply = input.reply.trim().slice(0, MAX_REPLY_LENGTH);
  if (!reply) return { ok: false, error: "Write the answer first." };
  const ticket = (await listEventAsks(input.eventId)).find((item) => item.id === input.ticketId);
  if (!ticket) return { ok: false, error: "That ask is not on this event." };
  if (ticket.status === "resolved") return { ok: false, error: `Already answered by ${ticket.repliedBy || "the team"}.` };
  const saved = await getRuntimeStore().answerSupportRequest({ id: ticket.id, eventId: ticket.eventId, reply, repliedBy: input.repliedBy, repliedAt: now.toISOString() });
  if (!saved) return { ok: false, error: "That ask is not on this event." };
  // Two people can press at once: the store keeps the first, and the second is told so.
  return saved.reply === reply && saved.repliedBy === input.repliedBy ? { ok: true } : { ok: false, error: `Already answered by ${saved.repliedBy || "the team"}.` };
}
