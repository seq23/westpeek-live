import { sha256Hex } from "@/lib/security/portableCrypto";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { MilesTemplateApproval, MilesTemplateId } from "@/types/miles";

/**
 * Every word Miles may email on his own: four reminder wordings and the morning report's. They ship
 * as drafts. A partner approves each one once in Settings, and the yes is tied to these exact words:
 * edit a wording here and it is a draft again. The {brackets} are filled from the event's own rows.
 */
export interface MilesTemplate {
  id: MilesTemplateId;
  name: string;
  /** Who gets it and when, for the person approving it. */
  goesTo: string;
  subject: string;
  body: string;
  button: string;
}

const HELLO = "I'm Miles, West Peek's AI producer. I'm an AI assistant, not a person.";

export const MILES_TEMPLATES: MilesTemplate[] = [
  {
    id: "speaker_tech_check",
    name: "Speaker tech check",
    goesTo: "Speakers, 48 hours before they are on. Skipped for anyone who already passed the tech check.",
    subject: "Please run your tech check for {event}",
    body: `${HELLO}\n\n{start}\n\nBefore then, please run the tech check. It tests your camera, microphone and connection, so use the computer and the room you will use on the day.\n\nIf something doesn't pass, reply to this email and a person on the crew will help.`,
    button: "Run the tech check",
  },
  {
    id: "speaker_call",
    name: "Speaker green room call",
    goesTo: "Speakers, 2 hours and again 15 minutes before they are on.",
    subject: "Your green room for {event}",
    body: `${HELLO}\n\n{start}\n\nPlease be in the green room 15 minutes before that. It opens in your browser, and the crew brings you on from there.\n\nIf you can't get in, reply to this email and a person on the crew will help.`,
    button: "Open the green room",
  },
  {
    id: "sponsor_package",
    name: "Sponsor package",
    goesTo: "Sponsors, 48 hours and again 1 hour before the start. Held for any sponsor whose signed package is not typed in on the Sponsors page.",
    subject: "What's in your package for {event}",
    body: `${HELLO}\n\n{start}\n\nYour signed package says: {package}\n\nThat's everything in your signed terms. Your booth and your leads are in your sponsor portal. For anything else, reply to this email and a person will answer.`,
    button: "Open your sponsor portal",
  },
  {
    id: "attendee_start",
    name: "Attendee start time",
    goesTo: "Registered attendees who have not unsubscribed, 24 hours and again 10 minutes before the start.",
    subject: "{event} starts at {when}",
    body: `${HELLO}\n\n{start}\n\nIt plays in your browser, so there is nothing to install. If you registered on another device, the page can send you a link that brings your registration over.`,
    button: "Go to the event",
  },
  {
    id: "morning_report",
    name: "Morning report",
    goesTo: "The client, at 8:00 the next morning in the event's time zone. The same yes lets Miles send the producer a short recap.",
    subject: "How {event} went",
    body: `${HELLO}\n\nHere is what {event} recorded.\n\n{figures}\n\n{timing}\n\n{replays}\n\nWhat should we do differently next time? Reply to this email and a person will read it.`,
    button: "Open the full report",
  },
];

export function templateFor(id: string): MilesTemplate | undefined {
  return MILES_TEMPLATES.find((item) => item.id === id);
}

/** Fill the brackets. A bracket with no value is a bug, and no email with a hole in it may leave. */
export function fillTemplate(text: string, facts: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (!facts[key]) throw new Error(`No value for {${key}}.`);
    return facts[key];
  });
}

export function templateHash(template: MilesTemplate): Promise<string> {
  return sha256Hex(JSON.stringify([template.subject, template.body, template.button]));
}

export interface TemplateStanding {
  template: MilesTemplate;
  approved: boolean;
  /** Somebody said yes once, to words that have since changed. */
  changedSince: boolean;
  approval?: MilesTemplateApproval;
}

/** Where each wording stands. Throws when it cannot be read, and then nothing sends. */
export async function templateStandings(): Promise<TemplateStanding[]> {
  const approvals = await getRuntimeStore().listMilesApprovals();
  return Promise.all(MILES_TEMPLATES.map(async (template) => {
    const approval = approvals.find((item) => item.id === template.id);
    const same = approval?.textHash === await templateHash(template);
    return { template, approval, approved: Boolean(approval?.approved && same), changedSince: Boolean(approval?.approved && !same) };
  }));
}

/** `textHash` is the hash of the words that were on the approver's screen: a page left open over a change approves nothing. */
export async function setTemplateApproval(input: { id: string; textHash: string; approved: boolean; changedBy: string }, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const template = templateFor(input.id);
  if (!template) return { ok: false, error: "That is not one of Miles's emails." };
  const textHash = await templateHash(template);
  if (input.approved && input.textHash !== textHash) return { ok: false, error: "The words changed since this page opened. Reload it and read them again." };
  await getRuntimeStore().setMilesApproval({ id: template.id, textHash, approved: input.approved, changedBy: input.changedBy, changedAt: now.toISOString() });
  return { ok: true };
}
