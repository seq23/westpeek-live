import { sha256Hex } from "@/lib/security/portableCrypto";
import { resolveAudience } from "@/services/email/emailAudienceService";
import { suppressedAddresses, UnsubscribeListUnreadableError } from "@/services/email/emailSuppressionService";
import { checkSendAllowance } from "@/services/email/emailVolumeService";
import { listEventRecords } from "@/services/events/eventRepository";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { listGuestProfiles } from "@/services/guests/guestIdentityService";
import { sendAlert } from "@/services/miles/alerts";
import { isWestPeekOwnEvent, replyByLabel } from "@/services/miles/handoff";
import { sendMilesEmail, type MilesEmail } from "@/services/miles/milesEmail";
import { saysMoney } from "@/services/miles/moneyGuard";
import { morningFacts, reportDueAt } from "@/services/miles/morningReport";
import { ownerEmail } from "@/services/miles/notifyOwner";
import { getSponsorPackage } from "@/services/miles/sponsorPackage";
import { fillTemplate, templateFor, templateStandings } from "@/services/miles/templates";
import { getEventShow, segmentsForSpeaker } from "@/services/run-of-show/eventShow";
import { MILES_SEND_TRIES } from "@/services/runtime/runtimeStore";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { MilesCheck, MilesRemindersState, MilesTemplateId } from "@/types/miles";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";
import { eventGuestStateKey, type SpeakerTechCheckState } from "@/types/specialGuest";

/**
 * The reminder ladder and the morning report. The Worker's five-minute check (worker.ts) calls
 * runReminders. An email leaves only when a partner approved its exact words AND somebody switched
 * this event on; either one missing and nothing is even looked up. No model is called.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface Rung {
  id: string;
  template: MilesTemplateId;
  audience: "speakers" | "sponsors" | "attendees" | "client";
  label: string;
  /** Minutes before the start it is due, and how late it may still go. After that it is not sent at all. */
  before: number;
  grace: number;
}

export const LADDER: Rung[] = [
  { id: "speaker-48h", template: "speaker_tech_check", audience: "speakers", label: "Speakers: tech check, 48 hours before", before: 2880, grace: 360 },
  { id: "speaker-2h", template: "speaker_call", audience: "speakers", label: "Speakers: green room, 2 hours before", before: 120, grace: 30 },
  { id: "speaker-15m", template: "speaker_call", audience: "speakers", label: "Speakers: green room, 15 minutes before", before: 15, grace: 10 },
  { id: "sponsor-48h", template: "sponsor_package", audience: "sponsors", label: "Sponsors: package, 48 hours before", before: 2880, grace: 360 },
  { id: "sponsor-1h", template: "sponsor_package", audience: "sponsors", label: "Sponsors: package, 1 hour before", before: 60, grace: 20 },
  { id: "attendee-24h", template: "attendee_start", audience: "attendees", label: "Attendees: start time, 24 hours before", before: 1440, grace: 180 },
  { id: "attendee-10m", template: "attendee_start", audience: "attendees", label: "Attendees: start time, 10 minutes before", before: 10, grace: 9 },
];
/** The morning report counts from its own due time (reportDueAt), so before is 0. */
export const REPORT_RUNG: Rung = { id: "report", template: "morning_report", audience: "client", label: "Client: morning report, 8:00 the next morning", before: 0, grace: 600 };

export function isDue(rung: Pick<Rung, "before" | "grace">, anchor: number, now: number) {
  const due = anchor - rung.before * MINUTE;
  return now >= due && now < due + rung.grace * MINUTE;
}

const SENDING_STATUSES: RuntimeEventRecord["status"][] = ["published", "registration_open", "pre_event", "live"];
const OVER_STATUSES: RuntimeEventRecord["status"][] = [...SENDING_STATUSES, "ended", "replay_available"];

/** What the crew reads when a check held an event because the opt-outs could not be read. */
export const HELD_UNSUBSCRIBE_UNREADABLE = "Held: the unsubscribe list could not be read";

/** The check runs every five minutes; three missed in a row is a fault, not a quiet spell. */
export function checkIsStale(check: MilesCheck | undefined, now = Date.now()) {
  return !check || now - new Date(check.ranAt).getTime() > 20 * MINUTE;
}

export async function getRemindersState(eventId: string): Promise<MilesRemindersState | undefined> {
  return (await getRuntimeStore().getEventGuestState(eventGuestStateKey(eventId, "miles_reminders")))?.state as MilesRemindersState | undefined;
}

export async function setRemindersOn(input: { eventId: string; on: boolean; changedBy: string }, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const event = await ensureRuntimeEvent(input.eventId);
  if (!event || event.source === "seed") return { ok: false, error: "The demo has nobody real to remind." };
  const updatedAt = now.toISOString();
  const state: MilesRemindersState = { on: input.on, changedBy: input.changedBy, changedAt: updatedAt };
  await getRuntimeStore().setEventGuestState({ key: eventGuestStateKey(event.id, "miles_reminders"), eventId: event.id, kind: "miles_reminders", state, updatedAt });
  return { ok: true };
}

interface Planned { rung: Rung; emails: MilesEmail[]; /** Why somebody due is not being mailed; told once. */ held?: string }
interface Person { email: string; name?: string; guestId?: string }

/** Speakers and sponsors are written to by name about their own part, so the announcements unsubscribe does not apply (emailSuppressionService). */
async function guests(eventId: string, role: "speaker" | "sponsor"): Promise<Person[]> {
  const byEmail = new Map<string, Person>();
  for (const guest of await listGuestProfiles(eventId, role)) {
    const email = (guest.email || "").trim().toLowerCase();
    if (email.includes("@")) byEmail.set(email, { email, name: guest.name, guestId: guest.guestId });
  }
  return Array.from(byEmail.values());
}

const sendId = async (event: RuntimeEventRecord, rung: Rung, anchor: number, email: string) => `${event.id}:${rung.id}:${new Date(anchor).toISOString()}:${(await sha256Hex(email)).slice(0, 24)}`;

async function planReminders(event: RuntimeEventRecord, approved: Set<MilesTemplateId>, now: number): Promise<Planned[]> {
  const planned: Planned[] = [];
  const eventStart = new Date(event.startAt).getTime();
  const write = async (rung: Rung, person: Person, anchor: number, path: string, facts: Record<string, string> = {}, start?: string): Promise<MilesEmail> => {
    const template = templateFor(rung.template)!;
    const when = replyByLabel(new Date(anchor).toISOString(), event.timezone, now);
    const all = { event: event.name, when, start: start || `${event.name} starts at ${when}.`, ...facts };
    return { id: await sendId(event, rung, anchor, person.email), template: rung.template, eventId: event.id, eventName: event.name, to: person.email, name: person.name, subject: fillTemplate(template.subject, all), body: fillTemplate(template.body, all), path, button: template.button, unsubscribe: rung.audience === "attendees" };
  };
  const live = LADDER.filter((rung) => approved.has(rung.template));

  // A speaker's clock is their own first segment; with none assigned, it is the show's start.
  const speakerRungs = live.filter((rung) => rung.audience === "speakers");
  if (speakerRungs.length) {
    const [people, show] = await Promise.all([guests(event.id, "speaker"), getEventShow(event.id, now)]);
    for (const rung of speakerRungs) {
      const emails: MilesEmail[] = [];
      for (const person of people) {
        const own = segmentsForSpeaker(show, person.guestId!)[0]?.segment;
        const anchor = own ? new Date(own.startAt).getTime() : eventStart;
        if (!isDue(rung, anchor, now)) continue;
        if (rung.template === "speaker_tech_check") {
          const check = (await getRuntimeStore().getEventGuestState(eventGuestStateKey(event.id, "speaker_tech_check", person.guestId)))?.state as SpeakerTechCheckState | undefined;
          if (check?.status === "ready") continue;
        }
        const start = own ? `You're on at ${replyByLabel(own.startAt, event.timezone, now)} at ${event.name}: ${own.title}.` : undefined;
        emails.push(await write(rung, person, anchor, `/speaker/events/${event.id}/${rung.template === "speaker_tech_check" ? "tech-check" : "green-room"}`, {}, start));
      }
      planned.push({ rung, emails });
    }
  }

  for (const rung of live.filter((item) => item.audience === "sponsors" && isDue(item, eventStart, now))) {
    const emails: MilesEmail[] = [];
    const missing: string[] = [];
    for (const person of await guests(event.id, "sponsor")) {
      const text = ((await getSponsorPackage(event.id, person.guestId!))?.text || "").trim();
      if (!text || saysMoney(text)) { missing.push(person.name || person.email); continue; }
      emails.push(await write(rung, person, eventStart, `/sponsor/events/${event.id}`, { package: /[.!?]$/.test(text) ? text : `${text}.` }));
    }
    planned.push({ rung, emails, held: missing.length ? `No signed package typed in for ${missing.join(", ")}, so Miles did not write to them. Add it on the Sponsors page.` : undefined });
  }

  for (const rung of live.filter((item) => item.audience === "attendees" && isDue(item, eventStart, now))) {
    // Someone who is also speaking or sponsoring already hears from the rungs above.
    const working = new Set([...(await guests(event.id, "speaker")), ...(await guests(event.id, "sponsor"))].map((person) => person.email));
    const audience = await resolveAudience({ kind: "attendees", eventId: event.id });
    const emails: MilesEmail[] = [];
    for (const person of audience.members) if (!working.has(person.email)) emails.push(await write(rung, person, eventStart, `/venue/${event.id}/lobby`));
    planned.push({ rung, emails });
  }
  return planned;
}

async function planReport(event: RuntimeEventRecord, now: number): Promise<Planned[]> {
  const rung = REPORT_RUNG;
  const due = reportDueAt(event);
  if (!isDue(rung, due, now)) return [];
  const facts = await morningFacts(event, now);
  if (!facts) return [{ rung, emails: [], held: "The show recorded nothing, so there is no morning report." }];
  const template = templateFor(rung.template)!;
  const base = { template: rung.template, eventId: event.id, eventName: event.name, unsubscribe: false } as const;
  const emails: MilesEmail[] = [];
  const own = isWestPeekOwnEvent(event);
  // West Peek's own events have no client to report to; people holding a client link there are not one client.
  const audience = own ? undefined : await resolveAudience({ kind: "client", eventId: event.id });
  const clients = audience ? [...audience.members, ...audience.suppressed] : [];
  for (const person of clients) {
    emails.push({ ...base, id: await sendId(event, rung, due, person.email), to: person.email, name: person.name, subject: fillTemplate(template.subject, facts.client), body: fillTemplate(template.body, facts.client), path: `/client/${event.clientSlug}/events/${event.id}/reports`, button: template.button });
  }
  // The recap follows the hand-off table: Sequoia for West Peek's own events, Scooter for a client's.
  const owner = own ? "sequoia" : "scooter";
  const to = await ownerEmail(owner);
  if (to) emails.push({ ...base, id: await sendId(event, rung, due, `recap:${to}`), to, name: own ? "Sequoia" : "Scooter", subject: `Morning recap: ${event.name}`, body: facts.recap, path: `/app/events/${event.id}/run-of-show`, button: "Open the show log" });
  const held = [!own && !clients.length ? "No client address on this event, so the report went to nobody outside." : "", to ? "" : `No address for ${own ? "Sequoia" : "Scooter"} on the team list in Settings, so no recap was sent.`].filter(Boolean).join(" ");
  return [{ rung, emails, held: held || undefined }];
}

/** A problem buzzes the producer's phone once per event and rung, and stays on the event's Communications page. */
async function tellOnce(event: Pick<RuntimeEventRecord, "id" | "name">, rungId: string, what: string, body: string, now: Date) {
  console.error(`[miles] ${event.id} ${rungId}: ${body}`);
  if (!await getRuntimeStore().claimMilesCapAlert(`reminder:${event.id}:${rungId}:${what}`, now.toISOString())) return;
  await sendAlert({ kind: "outage", eventId: event.id, title: `Miles's emails: ${event.name}`, body, url: `/app/events/${event.id}/communications#miles-reminders` });
}

async function deliver(event: RuntimeEventRecord, plan: Planned, now: Date): Promise<{ sent: number; failed: number; notes: string[] }> {
  const store = getRuntimeStore();
  const notes: string[] = [];
  if (plan.held) {
    notes.push(plan.held);
    await tellOnce(event, plan.rung.id, "held", plan.held, now);
  }
  const before = new Map((await store.listMilesSends(event.id)).map((item) => [item.id, item]));
  const open = plan.emails.filter((email) => {
    const send = before.get(email.id);
    return !send || (send.status === "failed" && send.attempts < MILES_SEND_TRIES);
  });
  if (!open.length) return { sent: 0, failed: 0, notes };
  const allowance = await checkSendAllowance(open.length, now);
  if (!allowance.ok) {
    const reason = `${plan.rung.label}: not sent. ${allowance.reason}`;
    await tellOnce(event, plan.rung.id, "allowance", reason, now);
    return { sent: 0, failed: open.length, notes: [...notes, reason] };
  }
  let sent = 0;
  let lastError = "";
  let failed = 0;
  for (const email of open) {
    if (!await store.claimMilesSend({ id: email.id, eventId: event.id, rung: plan.rung.id, createdAt: now.toISOString() })) continue;
    // A throw here must still settle the row: a row left "claimed" is never tried again.
    const result = await sendMilesEmail(email).catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }));
    await store.settleMilesSend({ id: email.id, status: result.ok ? "sent" : "failed", reason: result.ok ? undefined : result.error.slice(0, 300), updatedAt: new Date().toISOString() });
    if (result.ok) sent += 1;
    else { failed += 1; lastError = result.error; }
  }
  if (failed) {
    const reason = `${plan.rung.label}: ${failed} of ${open.length} did not go out (${lastError.slice(0, 160)}). Each is tried ${MILES_SEND_TRIES} times.`;
    notes.push(reason);
    await tellOnce(event, plan.rung.id, "failed", reason, now);
  }
  return { sent, failed, notes };
}

/** One check. Safe to run twice at once: each email is claimed in one step before it leaves. */
export async function runReminders(now = new Date()): Promise<MilesCheck> {
  const store = getRuntimeStore();
  const at = now.getTime();
  const total: MilesCheck = { ranAt: now.toISOString(), sent: 0, failed: 0, note: "" };
  const notes: string[] = [];
  const approved = new Set((await templateStandings()).filter((item) => item.approved).map((item) => item.template.id));
  if (!approved.size) {
    notes.push("No wording is approved yet, so nothing can send.");
  } else {
    const events = (await listEventRecords()).filter((event) => event.source !== "seed" && new Date(event.startAt).getTime() <= at + 48 * HOUR && new Date(event.endAt).getTime() > at - 48 * HOUR);
    for (const listed of events) {
      try {
        if (!(await getRemindersState(listed.id))?.on) continue;
        const event = await ensureRuntimeEvent(listed.id);
        if (!event) continue;
        const upcoming = SENDING_STATUSES.includes(event.status) && new Date(event.endAt).getTime() > at;
        const plans = [
          ...(upcoming ? await planReminders(event, approved, at) : []),
          ...(approved.has("morning_report") && OVER_STATUSES.includes(event.status) ? await planReport(event, at) : []),
        ];
        // Something is due: nothing for this event goes unless the unsubscribe list can be read.
        if (plans.length) await suppressedAddresses();
        for (const plan of plans) {
          const result = await deliver(event, plan, now);
          total.sent += result.sent;
          total.failed += result.failed;
          notes.push(...result.notes.map((note) => `${event.name}: ${note}`));
        }
      } catch (error) {
        // One event that cannot be read must not cost the others their reminders.
        const held = error instanceof UnsubscribeListUnreadableError;
        const reason = held
          ? `${HELD_UNSUBSCRIBE_UNREADABLE}, so no email went for this event. It tries again in five minutes.`
          : `The check could not finish this event (${error instanceof Error ? error.message.slice(0, 160) : "unknown error"}). It tries again in five minutes.`;
        total.failed += 1;
        // Held notes go first so the length cut below never drops them.
        if (held) notes.unshift(`${listed.name}: ${reason}`);
        else notes.push(`${listed.name}: ${reason}`);
        // Once a day for the list, so a later outage buzzes again.
        await tellOnce(listed, "check", held ? `unsubscribe-${now.toISOString().slice(0, 10)}` : "error", reason, now).catch(() => undefined);
      }
    }
  }
  total.note = notes.join(" ").slice(0, 1000);
  await store.setMilesCheck(total);
  console.log(`OUTPUT ${total.sent} miles_emails failed=${total.failed}${total.note ? ` note="${total.note}"` : ""}`);
  return total;
}
