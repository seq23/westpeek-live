import { codeStem, derivedCodes, stemWithSuffix, codeKey, CODE_PREFIX, ROLE_SEGMENT } from "@/lib/access/accessCodes";
import type { RegistrationQuestion } from "@/types/attendeeRegistration";
import { releaseIngressForEvent } from "@/services/video/livekitIngressService";
import { applyStageStreamSignal, getOrCreateStageStreamState } from "@/services/video/stageStreamStateService";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { findEventIndexRecord, getAttendeeConfig, getEventConfig, getEventConfigPackage, getEventIndex } from "@/services/events/eventConfigRepository";
import { createAuditLog } from "@/services/audit";
import { getHouseDefaults } from "@/services/agencies/houseDefaultsService";
import { RUNTIME_EVENTS_MIGRATION_FILE, RUNTIME_TABLE_MIGRATIONS, RuntimeSchemaMissingError, type RuntimeAccessCodes, type RuntimeClientRecord, type RuntimeEventFormat, type RuntimeEventRecord, type RuntimeEventSession } from "@/types/runtimeEvent";
import type { EventStatus } from "@/types/core";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";
import { isEndedStatus } from "@/services/run-of-show/showProgress";

/**
 * The one event source every surface reads.
 *
 * Order of truth: the runtime store (D1 in production, the file store in
 * local/e2e) first, then the compiled JSON seed events under data/events/*.
 * Seed events keep working — CI and the deployed proofs depend on `demo` — but
 * they are marked `source: "seed"` so the owner's lists can hide them.
 */

const SEED_START_AT: Record<string, string> = {
  "event-summit": "2026-06-12T15:00:00.000Z",
  "event-webinar": "2026-05-20T16:00:00.000Z",
  "event-demo-day": "2026-07-09T17:00:00.000Z",
  "event-expo": "2026-06-25T15:00:00.000Z",
  "event-workshop": "2026-04-30T15:00:00.000Z",
};

function seedEventRecord(slug: string): RuntimeEventRecord | undefined {
  const index = findEventIndexRecord(slug);
  const config = getEventConfig(slug);
  if (!index || !config) return undefined;
  const pkg = getEventConfigPackage(config.slug);
  const attendee = getAttendeeConfig(config.slug);
  const startAt = SEED_START_AT[config.id] || "2026-06-12T15:00:00.000Z";
  const endAt = new Date(new Date(startAt).getTime() + 1000 * 60 * 60 * 5).toISOString();
  return {
    id: config.id,
    slug: config.slug,
    name: config.name,
    format: "stage",
    eventType: "virtual_summit",
    status: (index.status || config.state) as EventStatus,
    clientName: config.client,
    clientSlug: config.clientSlug || "client",
    description: `${config.name} — compiled demo/seed event from ${index.configPath}.`,
    startAt,
    endAt,
    timezone: config.timezone,
    joinCode: config.publicCode,
    accessCodes: { crew: "", speaker: "", sponsor: "", vip: "", client: "" },
    registrationEnabled: Boolean(attendee?.joinStates.includes("registration_required")),
    branding: { logo: pkg.branding.logo, hero: pkg.branding.hero, theme: pkg.branding.theme },
    sessions: pkg.agenda.sessions.map((session, position) => ({
      id: String(session.id || `${config.id}-session-${position + 1}`),
      title: String(session.title || `Session ${position + 1}`),
      room: String(session.room || "Main Stage"),
      startAt,
      endAt,
    })),
    source: "seed",
    createdBy: "seed",
    createdByLabel: "Compiled seed event",
    createdAt: startAt,
    updatedAt: startAt,
  };
}

export function listSeedEventRecords(): RuntimeEventRecord[] {
  return getEventIndex().map((record) => seedEventRecord(record.slug)).filter((record): record is RuntimeEventRecord => Boolean(record));
}

export function isSeedEventId(idOrSlug: string | undefined) {
  if (!idOrSlug) return false;
  return Boolean(findEventIndexRecord(idOrSlug));
}

export function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(length: number) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let index = 0; index < length; index += 1) out += CODE_ALPHABET[bytes[index] % CODE_ALPHABET.length];
  return out;
}

/** Join codes are short, lower-case, and typeable from a phone: `wpl-k7m2` style. */
export function mintJoinCode() {
  return `wpl-${randomCode(4).toLowerCase()}${randomCode(2).toLowerCase()}`;
}

export function mintAccessCodes(): RuntimeAccessCodes {
  return {
    crew: `CREW-${randomCode(6)}`,
    speaker: `SPK-${randomCode(6)}`,
    sponsor: `SPN-${randomCode(6)}`,
    vip: `VIP-${randomCode(6)}`,
    client: `CLT-${randomCode(6)}`,
  };
}

/**
 * The readable scheme (16 Sep 2026): every code for an event is WPL-[ROLE-]STEM, where the stem is
 * the first six letters of the event's own name. One stem to remember, the role written in the
 * code. Two live events can want the same stem ("Sequoia's first Room" and "…second Room" both
 * give SEQUOI), so the stem is checked against every other non-archived event and takes the next
 * free digit — never two live events on one code. An archived event still holds its join code (the
 * database keeps join codes unique across every row, and a restore brings it back), so that one
 * stays taken.
 */
export async function freeCodeStem(name: string, eventId: string, events?: RuntimeEventRecord[]): Promise<string> {
  const all = events || await getRuntimeStore().listRuntimeEvents().catch(() => [] as RuntimeEventRecord[]);
  const others = all.filter((event) => event.id !== eventId);
  const takenKeys = new Set<string>();
  for (const event of others) {
    takenKeys.add(codeKey(event.joinCode));
    if (event.status === "archived") continue;
    for (const code of Object.values(event.accessCodes || {})) takenKeys.add(codeKey(code));
  }
  const base = codeStem(name, eventId);
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const stem = stemWithSuffix(base, attempt);
    const candidate = derivedCodes(stem);
    const clashes = [candidate.join, candidate.crew, candidate.speaker, candidate.sponsor, candidate.vip, candidate.client].some((code) => takenKeys.has(codeKey(code)));
    if (!clashes) return stem;
  }
  // 50 events sharing one six-letter stem is not a thing, but never hand back a colliding code.
  return `${base}${randomCode(2)}`;
}

/**
 * The codes a new event gets. The join code is the public one, so it stays readable and derived from
 * the stem. Every role code is a server-minted random secret (WPL-CREW-K3J29XQ7): the 22 Dec 2026
 * security scan found that role codes built from the public stem could be worked out by anyone who
 * had the join code. The stem only decides the join code and the word in front of the random part.
 */
export function codesFromStem(stem: string): { joinCode: string; accessCodes: RuntimeAccessCodes } {
  const derived = derivedCodes(stem);
  const secret = (role: "crew" | "speaker" | "sponsor" | "vip" | "client") => `${CODE_PREFIX}-${ROLE_SEGMENT[role]}-${randomCode(8)}`;
  return {
    joinCode: derived.join.toLowerCase(),
    accessCodes: { crew: secret("crew"), speaker: secret("speaker"), sponsor: secret("sponsor"), vip: secret("vip"), client: secret("client") },
  };
}

export interface CreateEventInput {
  name: string;
  when: "now" | "later";
  format?: RuntimeEventFormat;
  eventType?: string;
  clientId?: string;
  clientName?: string;
  startAt?: string;
  timezone?: string;
  description?: string;
  source?: "runtime" | "request";
  /** Made already put away (a draft for a marked check): Restore gives the ordinary draft. */
  bornArchived?: boolean;
  /** The "Tell us more" questions; undefined keeps the default four. */
  registrationQuestions?: RegistrationQuestion[];
  /** From a template: how long the event runs and the sessions it opens with. */
  durationMinutes?: number;
  templateSessions?: Array<{ title: string; minutes: number }>;
}

export interface EventListOptions {
  includeSeed?: boolean;
  includeArchived?: boolean;
}

export interface RuntimeSchemaStatus {
  ok: boolean;
  store: "d1" | "file";
  missingTables: string[];
  migrationFile: string;
  detail?: string;
}

function storeKind(): "d1" | "file" {
  return getRuntimeStore().kind;
}

/**
 * The ways a phone keyboard mangles "wpl-vxckx6": capitals, an en dash or a space for the hyphen,
 * the hyphen dropped, "wpl" autocorrected away, whitespace around it. The owner's first real Room
 * (16 Sep 2026) failed to join from her phone on exactly this. Every variant maps to the one code.
 */
export function joinCodeCandidates(raw: string): string[] {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return [];
  const out = new Set<string>([trimmed]);
  const alnum = trimmed.replace(/[^a-z0-9]/g, "");
  if (alnum.startsWith("wpl") && alnum.length > 3) out.add(`wpl-${alnum.slice(3)}`);
  else if (alnum.length >= 6 && alnum.length <= 8) out.add(`wpl-${alnum}`);
  if (alnum) out.add(alnum);
  return Array.from(out);
}

export async function findEventRecord(codeOrSlugOrId: string | undefined): Promise<RuntimeEventRecord | undefined> {
  const key = codeOrSlugOrId?.trim().toLowerCase();
  if (!key) return undefined;
  try {
    const exact = await getRuntimeStore().getRuntimeEvent(key);
    if (exact) return exact;
    for (const candidate of joinCodeCandidates(key)) {
      if (candidate === key) continue;
      const runtime = await getRuntimeStore().getRuntimeEvent(candidate);
      if (runtime) return runtime;
    }
    // A custom join code ("summit-one") typed in any case, with spaces or without the hyphen: match on
    // the code's letters and digits alone. Only reached on a miss.
    const wanted = codeKey(key);
    if (wanted.length >= 4) {
      const byKey = (await getRuntimeStore().listRuntimeEvents()).find((event) => codeKey(event.joinCode) === wanted);
      if (byKey) return byKey;
    }
  } catch (error) {
    if (!(error instanceof RuntimeSchemaMissingError)) throw error;
    // Table not migrated yet: seed events must keep resolving.
  }
  return seedEventRecord(key);
}

export async function listEventRecords(options: EventListOptions = {}): Promise<RuntimeEventRecord[]> {
  let runtime: RuntimeEventRecord[] = [];
  try {
    runtime = await getRuntimeStore().listRuntimeEvents();
  } catch (error) {
    if (!(error instanceof RuntimeSchemaMissingError)) throw error;
  }
  const seeds = options.includeSeed ? listSeedEventRecords() : [];
  const all = [...runtime, ...seeds];
  return options.includeArchived ? all : all.filter((event) => event.status !== "archived");
}

async function uniqueSlug(base: string) {
  const store = getRuntimeStore();
  let candidate = base || "event";
  if (isSeedEventId(candidate)) candidate = `${candidate}-${randomCode(3).toLowerCase()}`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await store.getRuntimeEvent(candidate);
    if (!existing) return candidate;
    candidate = `${base}-${randomCode(3).toLowerCase()}`;
  }
  return `${base}-${randomCode(6).toLowerCase()}`;
}

/**
 * A `datetime-local` value has no zone. `new Date("2026-09-23T03:00")` reads it in the Worker's
 * clock — UTC — so on 15 Sep 2026 a Later event typed as 3:00 AM Chicago was saved as 03:00Z and
 * shown as 10:00 PM the night before. The form also carries the event's timezone; the wall-clock
 * time is read in THAT zone. Pure and exact for any IANA zone via Intl, no library.
 */
export function zonedLocalToIso(local: string, timeZone: string): string {
  // Only a bare wall-clock value is zoned; anything carrying its own offset or Z is an instant.
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(local.trim());
  if (!m) {
    const parsed = new Date(local);
    if (Number.isNaN(parsed.getTime())) throw new Error("Start date and time are not readable.");
    return parsed.toISOString();
  }
  const [, y, mo, d, h, mi, sec] = m;
  const asUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec ?? 0));
  const offsetAt = (utcMs: number) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
    const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    return wall - utcMs;
  };
  // Two passes: the offset at the guess, then the offset at the corrected instant (DST edges).
  let utc = asUtc - offsetAt(asUtc);
  utc = asUtc - offsetAt(utc);
  return new Date(utc).toISOString();
}

/** A template's agenda becomes the event's sessions, laid end to end from the start time. */
function sessionsFromTemplate(eventId: string, startAt: string, sessions: Array<{ title: string; minutes: number }>): RuntimeEventSession[] {
  let cursor = new Date(startAt).getTime();
  return sessions.slice(0, 20).map((session, index) => {
    const start = new Date(cursor).toISOString();
    cursor += Math.max(5, session.minutes) * 60_000;
    return { id: `${eventId}-session-${index + 1}`, title: session.title, room: index === 0 ? "Main Stage" : session.title, startAt: start, endAt: new Date(cursor).toISOString() };
  });
}

function defaultSessions(eventId: string, name: string, format: RuntimeEventFormat, startAt: string, endAt: string): RuntimeEventSession[] {
  return [{ id: `${eventId}-main-stage`, title: format === "room" ? `${name} room` : "Main stage", room: format === "room" ? "Room" : "Main Stage", startAt, endAt }];
}

/**
 * After an event is created, scheduled, re-timed or restored: if it will not fit the plans we are
 * on, the server logs one NOTICE [PLAN_TOO_SMALL] line (and the next page shows the red banner).
 * Imported lazily: the plan-fit service reads this module, so a static import would be a cycle.
 */
async function noticePlanFit(record: RuntimeEventRecord) {
  await import("@/services/capacity/livekitPlanFitService").then((mod) => mod.noticeEventPlanFit(record)).catch(() => undefined);
}

export async function createEventRecord(input: CreateEventInput, actor: WorkspaceActor): Promise<RuntimeEventRecord> {
  const name = input.name.trim();
  if (!name) throw new Error("Event name is required.");
  const now = new Date();
  // What the house says, for anything the form did not: the zone, the networking match length, how
  // long an attendee stays registered. Settings is where those are set; this is where they land.
  const house = await getHouseDefaults();
  const startAt = input.when === "now" || !input.startAt ? now.toISOString() : zonedLocalToIso(input.startAt, input.timezone || house.defaultTimezone);
  const durationMinutes = Math.max(15, Math.min(480, Number(input.durationMinutes) || 120));
  const endAt = new Date(new Date(startAt).getTime() + 1000 * 60 * durationMinutes).toISOString();
  const format: RuntimeEventFormat = input.format === "room" ? "room" : "stage";
  const slug = await uniqueSlug(slugify(name));
  const client = await resolveClientForEvent(input, actor);
  const record: RuntimeEventRecord = {
    id: slug,
    slug,
    name,
    format,
    eventType: input.eventType?.trim() || (format === "room" ? "community_event" : "webinar"),
    status: input.when === "now" ? "live" : "draft",
    clientId: client?.id,
    clientName: client?.name || "West Peek",
    clientSlug: client?.slug || "west-peek",
    description: input.description?.trim() || undefined,
    startAt,
    endAt,
    timezone: input.timezone?.trim() || house.defaultTimezone,
    ...codesFromStem(await freeCodeStem(name, slug)),
    registrationEnabled: false,
    registrationQuestions: input.registrationQuestions?.length ? input.registrationQuestions : house.defaultRegistrationQuestions,
    attendeeSessionDays: house.defaultAttendeeSessionDays,
    branding: { logo: "west-peek-live", hero: name, theme: "west-peek-live" },
    sessions: input.templateSessions?.length ? sessionsFromTemplate(slug, startAt, input.templateSessions) : defaultSessions(slug, name, format, startAt, endAt),
    source: input.source || "runtime",
    createdBy: actor.id,
    createdByLabel: actor.label,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...(input.bornArchived ? { status: "archived" as const, statusBeforeArchive: "draft" as const, archivedAt: now.toISOString() } : {}),
  };
  await getRuntimeStore().upsertRuntimeEvent(record);
  // Networking settings are a row per event, not a field on the event, so the house match length is
  // inherited by writing that row now. Change the default in Settings and the next event gets it;
  // events already created keep whatever they were set to.
  // Imported here rather than at the top: the networking service reads this module, and a static
  // import back into it would be a cycle evaluated before either module's constants exist.
  await import("@/services/speed-networking/speedNetworkingService")
    .then((mod) => mod.setNetworkingSettings(record.id, { open: true, matchMinutes: house.defaultNetworkingMatchMinutes }, actor.id))
    .catch(() => undefined);
  await createAuditLog({
    agencyId: "west-peek",
    clientId: record.clientId,
    eventId: record.id,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: "event_created",
    newValue: { status: record.status, when: input.when },
    resourceType: "event",
    resourceId: record.id,
    visibility: "internal_agency",
  }).catch(() => undefined);
  await noticePlanFit(record);
  return record;
}

async function resolveClientForEvent(input: CreateEventInput, actor: WorkspaceActor): Promise<RuntimeClientRecord | undefined> {
  if (input.clientId?.trim()) {
    const existing = await findClientRecord(input.clientId.trim());
    if (existing) return backInUse(existing, actor);
  }
  const clientName = input.clientName?.trim();
  if (!clientName || clientName.toLowerCase() === "west peek") return undefined;
  const existingByName = (await listClientRecords()).find((client) => client.name.toLowerCase() === clientName.toLowerCase());
  if (existingByName) return backInUse(existingByName, actor);
  return createClientRecord({ name: clientName }, actor);
}

export type EventPatch = Partial<Pick<RuntimeEventRecord, "name" | "eventType" | "description" | "startAt" | "endAt" | "timezone" | "registrationEnabled" | "registrationQuestions" | "attendeeSessionDays" | "branding" | "sessions" | "clientName" | "clientSlug" | "clientId" | "format">>;

async function requireRuntimeEvent(id: string) {
  const event = await getRuntimeStore().getRuntimeEvent(id);
  if (!event) throw new Error(`Runtime event ${id} was not found. Seed/demo events are compiled and cannot be edited here.`);
  return event;
}

export async function updateEventRecord(id: string, patch: EventPatch, actor: WorkspaceActor) {
  const event = await requireRuntimeEvent(id);
  const updated: RuntimeEventRecord = { ...event, ...patch, updatedAt: new Date().toISOString() };
  await getRuntimeStore().upsertRuntimeEvent(updated);
  await createAuditLog({ agencyId: "west-peek", clientId: updated.clientId, eventId: updated.id, actorUserId: actor.id, actorRole: actor.role, action: "event_updated", resourceType: "event", resourceId: updated.id, visibility: "internal_agency" }).catch(() => undefined);
  if (patch.startAt !== undefined || patch.endAt !== undefined || patch.format !== undefined) await noticePlanFit(updated);
  return updated;
}

/**
 * When the show FIRST became ended. `updatedAt` moves on every later change (replay published,
 * archive, an edit, a new host code), so it cannot say when the show stopped. Set once, when the
 * event turns to ended or a live one is put away; kept through replay and archive; cleared when the
 * event is taken out of the ended statuses. An event already ended without it stays without it.
 */
function endedAtAfter(event: RuntimeEventRecord, next: EventStatus) {
  if (!isEndedStatus(next)) return undefined;
  if (event.endedAt) return event.endedAt;
  return !isEndedStatus(event.status) && (next === "ended" || event.status === "live") ? new Date().toISOString() : undefined;
}

export async function setEventStatus(id: string, status: EventStatus, actor: WorkspaceActor) {
  const event = await requireRuntimeEvent(id);
  const updated: RuntimeEventRecord = { ...event, status, endedAt: endedAtAfter(event, status), updatedAt: new Date().toISOString() };
  if (status === "live" && new Date(event.startAt).getTime() > Date.now()) updated.startAt = new Date().toISOString();
  await getRuntimeStore().upsertRuntimeEvent(updated);
  // TAKING AN ENDED EVENT LIVE AGAIN RESETS ITS STAGE. The venue follows the stage state, and an
  // "End the show" leaves it ENDED — so "Go live" on the publish page put the event back on the
  // join code while every attendee still read "Event ended" (16 Sep 2026). Publish / go live /
  // back to draft on a stage that was ended returns it to the ready state, keeping the ingress
  // credentials if any survived.
  if (["live", "registration_open", "pre_event", "published", "draft"].includes(status)) {
    const stage = await getOrCreateStageStreamState(updated.id, "main-stage").catch(() => undefined);
    if (stage && (stage.streamStatus === "ENDED" || stage.operatorMarkedShowEnded)) {
      await applyStageStreamSignal({ eventId: updated.id, stageId: "main-stage", signal: "operator_reset_primary", reason: `Event set to ${status} after an ended show; stage reset to ready.` }).catch(() => undefined);
    }
  }
  await createAuditLog({ agencyId: "west-peek", clientId: updated.clientId, eventId: updated.id, actorUserId: actor.id, actorRole: actor.role, action: "event_status_changed", previousValue: event.status, newValue: status, resourceType: "event", resourceId: updated.id, visibility: "internal_agency" }).catch(() => undefined);
  await noticePlanFit(updated);
  return updated;
}

export async function archiveEventRecord(id: string, actor: WorkspaceActor) {
  const event = await requireRuntimeEvent(id);
  if (event.status === "archived") return event;
  const updated: RuntimeEventRecord = { ...event, status: "archived", endedAt: endedAtAfter(event, "archived"), statusBeforeArchive: event.status, archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  await getRuntimeStore().upsertRuntimeEvent(updated);
  // A put-away event gives its LiveKit ingress back; Restore mints a fresh one on demand.
  await releaseIngressForEvent(updated.id).catch(() => undefined);
  await createAuditLog({ agencyId: "west-peek", clientId: updated.clientId, eventId: updated.id, actorUserId: actor.id, actorRole: actor.role, action: "event_archived", resourceType: "event", resourceId: updated.id, visibility: "internal_agency" }).catch(() => undefined);
  return updated;
}

export async function restoreEventRecord(id: string, actor: WorkspaceActor) {
  const event = await requireRuntimeEvent(id);
  if (event.status !== "archived") return event;
  // An event that comes back brings its client back with it: an archived client never holds a working event.
  const client = event.clientId ? await findClientRecord(event.clientId) : undefined;
  if (client) await backInUse(client, actor);
  const restoredStatus: EventStatus = event.statusBeforeArchive && event.statusBeforeArchive !== "archived" ? event.statusBeforeArchive : "draft";
  const updated: RuntimeEventRecord = { ...event, status: restoredStatus, endedAt: endedAtAfter(event, restoredStatus), statusBeforeArchive: undefined, archivedAt: undefined, updatedAt: new Date().toISOString() };
  await getRuntimeStore().upsertRuntimeEvent(updated);
  await createAuditLog({ agencyId: "west-peek", clientId: updated.clientId, eventId: updated.id, actorUserId: actor.id, actorRole: actor.role, action: "event_restored", resourceType: "event", resourceId: updated.id, visibility: "internal_agency" }).catch(() => undefined);
  await noticePlanFit(updated);
  return updated;
}

// Clients ---------------------------------------------------------------

/**
 * Archiving puts a client out of the working lists and pickers and deletes nothing. A client with an
 * event that is not archived cannot be archived, and naming an archived client for an event (or
 * restoring one of its events) restores it, so the two never disagree.
 */
async function setClientStatus(client: RuntimeClientRecord, status: RuntimeClientRecord["status"], actor: WorkspaceActor) {
  const updated: RuntimeClientRecord = { ...client, status, updatedAt: new Date().toISOString() };
  await getRuntimeStore().upsertRuntimeClient(updated);
  await createAuditLog({ agencyId: "west-peek", clientId: updated.id, actorUserId: actor.id, actorRole: actor.role, action: status === "archived" ? "client_archived" : "client_restored", previousValue: client.status, newValue: status, resourceType: "client", resourceId: updated.id, visibility: "internal_agency" }).catch(() => undefined);
  return updated;
}

async function requireClient(id: string) {
  const client = await findClientRecord(id);
  if (!client) throw new Error("That client no longer exists.");
  return client;
}

/** Restore goes to active: the table keeps no earlier status. */
async function backInUse(client: RuntimeClientRecord, actor: WorkspaceActor) {
  return client.status === "archived" ? setClientStatus(client, "active", actor) : client;
}

export async function archiveClientRecord(id: string, actor: WorkspaceActor) {
  const client = await requireClient(id);
  if (client.status === "archived") return client;
  const open = (await listEventRecords({ includeArchived: true })).filter((event) => event.status !== "archived" && (event.clientId === client.id || event.clientSlug === client.slug)).length;
  if (open) throw new Error(`${client.name.slice(0, 60)} still has ${open === 1 ? "an event that is not archived. Archive it first." : `${open} events that are not archived. Archive them first.`}`);
  return setClientStatus(client, "archived", actor);
}

export async function restoreClientRecord(id: string, actor: WorkspaceActor) {
  return backInUse(await requireClient(id), actor);
}

export interface CreateClientInput {
  name: string;
  industry?: string;
  primaryContactName?: string;
  primaryContactEmail?: string;
}

export async function listClientRecords(): Promise<RuntimeClientRecord[]> {
  try {
    return await getRuntimeStore().listRuntimeClients();
  } catch (error) {
    if (error instanceof RuntimeSchemaMissingError) return [];
    throw error;
  }
}

export async function findClientRecord(idOrSlug: string): Promise<RuntimeClientRecord | undefined> {
  const key = idOrSlug.trim().toLowerCase();
  if (!key) return undefined;
  return (await listClientRecords()).find((client) => client.id.toLowerCase() === key || client.slug.toLowerCase() === key);
}

export async function createClientRecord(input: CreateClientInput, actor: WorkspaceActor): Promise<RuntimeClientRecord> {
  const name = input.name.trim();
  if (!name) throw new Error("Client name is required.");
  const base = slugify(name) || "client";
  const existing = await listClientRecords();
  let slug = base;
  let attempt = 2;
  while (existing.some((client) => client.slug === slug)) slug = `${base}-${attempt++}`;
  const now = new Date().toISOString();
  const record: RuntimeClientRecord = {
    id: slug,
    slug,
    name,
    industry: input.industry?.trim() || undefined,
    primaryContactName: input.primaryContactName?.trim() || undefined,
    primaryContactEmail: input.primaryContactEmail?.trim() || undefined,
    status: "active",
    createdBy: actor.id,
    createdByLabel: actor.label,
    createdAt: now,
    updatedAt: now,
  };
  await getRuntimeStore().upsertRuntimeClient(record);
  await createAuditLog({ agencyId: "west-peek", clientId: record.id, actorUserId: actor.id, actorRole: actor.role, action: "client_created", resourceType: "client", resourceId: record.id, visibility: "internal_agency" }).catch(() => undefined);
  return record;
}

// Schema readiness ------------------------------------------------------

/**
 * Reports whether the runtime tables exist. Used by the workspace to turn a
 * missing migration into a named, visible stop instead of a silent failure.
 */
export async function getRuntimeSchemaStatus(): Promise<RuntimeSchemaStatus> {
  const store = getRuntimeStore();
  const missing: string[] = [];
  let detail: string | undefined;
  const probes: Array<[string, () => Promise<unknown>]> = [
    ["runtime_events", () => store.listRuntimeEvents()],
    ["runtime_clients", () => store.listRuntimeClients()],
    ["runtime_agency_settings", () => store.getAgencySettings("west-peek")],
    // Migration 0025: crew chat moderation. Probed by name so an unapplied mirror is a named stop.
    ["live_chat_moderation_states", () => store.listLiveChatModerationStates("__schema_probe__")],
    ["live_chat_post_rates", () => store.getLiveChatRateState("__schema_probe__")],
    // Migration 0026: special-guest identity and state.
    ["special_guest_profiles", () => store.listSpecialGuestProfiles("__schema_probe__")],
    ["event_guest_states", () => store.listEventGuestStates("__schema_probe__")],
    // Migration 0027: speed networking queue and matches.
    ["networking_queue_entries", () => store.listSpeedNetworkingEntries("__schema_probe__")],
    ["networking_queue_matches", () => store.listSpeedNetworkingMatches("__schema_probe__")],
    // Migration 0029: contacts across events.
    ["contacts", () => store.getContact("__schema_probe__")],
    // Migration 0033: contractors and vendors, and which events they are on.
    ["suppliers", () => store.listSuppliers()],
    ["supplier_event_links", () => store.listSupplierEventLinks()],
    // Migration 0037: the attendee client heartbeat the Diagnose panel reads.
    ["attendee_sessions.client_build_id", () => store.listAttendeeSessions("__schema_probe__", 1)],
  ];
  for (const [table, probe] of probes) {
    try {
      await probe();
    } catch (error) {
      if (error instanceof RuntimeSchemaMissingError) missing.push(table);
      else detail = error instanceof Error ? error.message : String(error);
    }
  }
  const migrationFile = missing.map((table) => RUNTIME_TABLE_MIGRATIONS[table]).find(Boolean) || RUNTIME_EVENTS_MIGRATION_FILE;
  return { ok: missing.length === 0 && !detail, store: storeKind(), missingTables: missing, migrationFile, detail };
}

export function isRuntimeSchemaMissing(error: unknown): error is RuntimeSchemaMissingError {
  return error instanceof RuntimeSchemaMissingError;
}
