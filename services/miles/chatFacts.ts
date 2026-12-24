import { answerJoin, type MilesAsker, type MilesLink } from "@/services/miles/concierge";
import { saysMoney } from "@/services/miles/moneyGuard";
import type { EventShow } from "@/services/run-of-show/eventShow";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/**
 * Everything typed Miles may say about one event, one numbered row at a time. Code writes every row
 * from the event's own public facts; a model only picks which rows answer. Cue notes, codes,
 * packages, prices, contracts and client memory are never read here, so they reach no model.
 */
export interface Fact {
  id: number;
  en: string;
  es: string;
  /** The same row with every name, company, title and room replaced by a label. Absent: never sent to Gemini. */
  masked?: string;
  link?: MilesLink;
  /** The asker's own session. */
  mine?: boolean;
  /** The room a session row is held in, or the room a room row is about. */
  room?: string;
  /** A row that only names a room. */
  roomRow?: boolean;
  /** The organizer's own words, quoted as typed in whatever language they were written. */
  asWritten?: boolean;
  /** Set on the rows a guest is shown when no model can answer; lower comes first. */
  detail?: number;
}

export interface Facts {
  rows: Fact[];
  /** Real name to label, for masking the question the same way the rows were. */
  labels: Array<[string, string]>;
}

/** One row is one sentence: punctuation that would split it, or line breaks, are taken out of the values. */
const clean = (value: string | undefined) => (value || "").replace(/[;!?\r\n]+/g, ",").replace(/\.(\s|$)/g, "$1").replace(/\.(?=\s)/g, "").replace(/\s+/g, " ").trim();

function zoned(iso: string, locale: string, zone: string, options: Intl.DateTimeFormatOptions) {
  try { return new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }).format(new Date(iso)); } catch { return new Intl.DateTimeFormat(locale, options).format(new Date(iso)); }
}

const DAY: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" };
const dayEn = (iso: string, zone: string) => zoned(iso, "en-US", zone, DAY);
/** No periods or "p. m." in Spanish rows: a row must stay one sentence. */
const dayEs = (iso: string, zone: string) => zoned(iso, "es-US", zone, DAY).replace(/\./g, "");
const timeEn = (iso: string, zone: string) => zoned(iso, "en-US", zone, { hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
const timeEs = (iso: string, zone: string) => zoned(iso, "es-US", zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const zoneName = (iso: string, zone: string) => zoned(iso, "en-US", zone, { hour: "numeric", timeZoneName: "short" }).split(" ").pop() || zone;

export function buildFacts(input: { event: RuntimeEventRecord; show: EventShow; asker: MilesAsker; now: number }): Facts {
  const { event, show, asker, now } = input;
  const zone = event.timezone;
  const labels = new Map<string, string>();
  const counts: Record<string, number> = {};
  const label = (value: string | undefined, kind: "E" | "C" | "P" | "R" | "S") => {
    const text = clean(value);
    if (!text) return "";
    const known = labels.get(text);
    if (known) return known;
    counts[kind] = (counts[kind] || 0) + 1;
    labels.set(text, `${kind}${counts[kind]}`);
    return `${kind}${counts[kind]}`;
  };
  const rows: Fact[] = [];
  const add = (row: Omit<Fact, "id">) => {
    // A row that talks about money is dropped whole: Miles never gives a figure.
    if (!saysMoney(row.en.toLowerCase())) rows.push({ id: rows.length + 1, ...row });
  };

  add({ en: "I'm Miles, an AI assistant, not a person", es: "Soy Miles, un asistente de inteligencia artificial, no una persona", masked: "I'm Miles, an AI assistant, not a person" });

  const name = clean(event.name);
  const eventLabel = label(event.name, "E");
  label(event.clientName, "C");
  const over = event.status === "ended" || event.status === "replay_available" || event.status === "archived";
  const tz = zoneName(event.startAt, zone);
  add({
    detail: 2,
    en: `${name} starts ${dayEn(event.startAt, zone)} at ${timeEn(event.startAt, zone)} and ends ${dayEn(event.endAt, zone)} at ${timeEn(event.endAt, zone)} ${tz}`,
    es: `${name} empieza el ${dayEs(event.startAt, zone)} a las ${timeEs(event.startAt, zone)} y termina el ${dayEs(event.endAt, zone)} a las ${timeEs(event.endAt, zone)} ${tz}`,
    masked: `The event ${eventLabel} starts ${dayEn(event.startAt, zone)} at ${timeEn(event.startAt, zone)} and ends ${dayEn(event.endAt, zone)} at ${timeEn(event.endAt, zone)} ${tz}`,
  });
  if (over) add({ detail: 2, en: `${name} is over`, es: `${name} ya terminó`, masked: `The event ${eventLabel} is over` });
  else if (show.current && (show.current.decidedBy === "mark" || new Date(event.startAt).getTime() <= now)) {
    add({ detail: 3, en: `On now: ${clean(show.current.segment.title)}`, es: `Ahora: ${clean(show.current.segment.title)}`, masked: `On now: ${label(show.current.segment.title, "S")}` });
    if (show.next) add({ detail: 3, en: `Next: ${clean(show.next.segment.title)} at ${timeEn(show.next.segment.startAt, zone)}`, es: `Después: ${clean(show.next.segment.title)} a las ${timeEs(show.next.segment.startAt, zone)}`, masked: `Next: ${label(show.next.segment.title, "S")} at ${timeEn(show.next.segment.startAt, zone)}` });
    if (show.delay) add({ detail: 3, en: `The show is running about ${show.delay.minutes} minutes behind`, es: `El programa va unos ${show.delay.minutes} minutos tarde`, masked: `The show is running about ${show.delay.minutes} minutes behind` });
  }

  const about: Array<Omit<Fact, "id">> = [];
  let coming = 0;
  const rooms = new Map<string, string[]>();
  for (const { segment } of show.segments) {
    const title = clean(segment.title);
    if (!title) continue;
    const mine = asker.role === "speaker" && segment.speakers.some((person) => person.id === asker.key || (!!asker.name && person.name === asker.name));
    const speakers = segment.speakers.map((person) => clean(person.name)).filter(Boolean);
    const host = clean(segment.host);
    const room = clean(segment.room);
    const from = segment.startAt;
    const to = segment.endAt;
    if (room) rooms.set(room, [...(rooms.get(room) || []), title]);
    const line = (values: { title: string; room: string; speakers: string[]; host: string }, spanish: boolean) => spanish
      ? [`${mine ? "Tu sesión, " : ""}${values.title}: ${dayEs(from, zone)}, de ${timeEs(from, zone)} a ${timeEs(to, zone)} ${tz}`, values.room && `sala ${values.room}`, values.speakers.length && `ponentes ${values.speakers.join(" y ")}`, values.host && `moderador o anfitrión ${values.host}`].filter(Boolean).join(", ")
      : [`${mine ? "Your session, " : ""}${values.title}: ${dayEn(from, zone)}, ${timeEn(from, zone)} to ${timeEn(to, zone)} ${tz}`, values.room && `room ${values.room}`, values.speakers.length && `speakers ${values.speakers.join(" and ")}`, values.host && `moderator or host ${values.host}`].filter(Boolean).join(", ");
    add({
      mine,
      room,
      // The asker's own session, then the next few that have not ended.
      detail: over ? undefined : mine ? 1 : new Date(to).getTime() > now && (coming += 1) <= 4 ? 4 : undefined,
      en: line({ title, room, speakers, host }, false),
      es: line({ title, room, speakers, host }, true),
      masked: line({ title: label(title, "S"), room: label(room, "R"), speakers: speakers.map((person) => label(person, "P")), host: label(host, "P") }, false),
    });
    // A session an organizer added has its title as its description: that is not a second fact.
    for (const sentence of (segment.description || "").split(/(?<=[.!?])\s+|\n+/).map(clean).filter((text) => text && text !== title).slice(0, 4)) about.push({ en: `About ${title}: ${sentence}`, es: `Sobre ${title}: ${sentence}`, asWritten: true });
  }

  // "Where is Studio B" asks about a room, not a session: each room gets a row of its own that names it.
  for (const [room, titles] of Array.from(rooms)) {
    const shown = titles.slice(0, 2);
    const more = titles.length > shown.length;
    add({
      room,
      roomRow: true,
      en: `${room} is a room at this event, used for ${shown.join(", ")}${more ? " and other sessions" : ""}`,
      es: `${room} es una sala de este evento, donde se hace: ${shown.join(", ")}${more ? " y otras sesiones" : ""}`,
      masked: `${label(room, "R")} is a room at this event, used for ${shown.map((title) => label(title, "S")).join(", ")}${more ? " and other sessions" : ""}`,
    });
  }

  if (asker.role !== "speaker" && asker.role !== "crew") {
    const join = answerJoin(event, asker.role, event.id);
    const text = join.reply.replace(/\.$/, "");
    add({ en: `${text}. ${join.link.label}: ${join.link.href}`, es: `Para entrar, usa este enlace: ${join.link.href}`, link: join.link });
  }

  // Free text has names nobody listed, so it goes to Workers AI only, never to Gemini.
  for (const sentence of (event.description || "").split(/(?<=[.!?])\s+|\n+/).map(clean).filter(Boolean).slice(0, 20)) about.push({ detail: 5, en: sentence, es: sentence, asWritten: true });
  for (const row of about) {
    if (rows.length >= 80 || rows.reduce((sum, item) => sum + item.en.length, 0) > 9_000) break;
    add(row);
  }
  return { rows: rows.slice(0, 80), labels: Array.from(labels) };
}
