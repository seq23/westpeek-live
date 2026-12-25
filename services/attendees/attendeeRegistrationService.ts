import { sha256Hex, randomId } from "@/lib/security/portableCrypto";
import { refusePreviewWrite } from "@/lib/auth/previewIdentity";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { maskEmail, upsertContactFromProfile } from "@/services/attendees/contactsService";
import { isSiteCheckProfile, SITE_CHECK_ANSWER } from "@/lib/forms/siteCheckMark";
import { admitInvitedVip } from "@/services/guests/vipGrantService";
import type { AttendeeProfile, AttendeeRegistrationInput, AttendeeRegistrationResult } from "@/types/attendeeRegistration";

function normalizeList(input?: string[]) {
  return Array.from(new Set((input || []).map((item) => item.trim()).filter(Boolean))).slice(0, 12);
}

export async function registerOrUpdateAttendee(input: AttendeeRegistrationInput): Promise<AttendeeRegistrationResult> {
  // A persona is already "registered" for rendering purposes; it must never mint a real profile row.
  refusePreviewWrite(input.previewAs, "register for the event");
  if (!input.eventId) throw new Error("eventId is required.");
  if (!input.name.trim()) throw new Error("Attendee name is required.");
  if (!input.email.includes("@")) throw new Error("Valid attendee email is required.");
  if (!input.company.trim()) throw new Error("Company or affiliation is required.");

  const store = getRuntimeStore();
  const now = new Date().toISOString();
  const emailHash = await sha256Hex(input.email.trim().toLowerCase());
  const lookup = store.getAttendeeProfileByEmailHash(input.eventId, emailHash);
  // With a mark, "is this a person already here?" has to be answered, never guessed: a failed read stops it.
  const existing = await (input.siteCheckRun ? lookup : lookup.catch(() => undefined));
  // The mark counts only for an address nobody holds here. A person's profile is registered as ever.
  const wasCheck = existing ? isSiteCheckProfile(existing) : false;
  const siteCheck = Boolean(input.siteCheckRun) && (!existing || wasCheck);
  const answers = { ...(existing?.extraAnswers || {}) };
  if (wasCheck) delete answers[SITE_CHECK_ANSWER];
  if (siteCheck) answers[SITE_CHECK_ANSWER] = input.siteCheckRun as string;
  const profile: AttendeeProfile = {
    attendeeId: existing?.attendeeId || randomId("attendee"),
    eventId: input.eventId,
    emailHash,
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
    emailMasked: maskEmail(input.email.trim().toLowerCase()),
    company: input.company.trim(),
    title: (input.title || "").trim() || existing?.title || "",
    personalWebsite: normalizeWebsite(input.personalWebsite),
    socialLinks: normalizeList(input.socialLinks),
    reasonForAttending: input.reasonForAttending?.trim() || undefined,
    interestingFact: input.interestingFact?.trim() || undefined,
    topicsOfInterest: normalizeList(input.topicsOfInterest),
    networkingGoals: input.networkingGoals?.trim() || undefined,
    networkingOptIn: input.networkingOptIn ?? existing?.networkingOptIn ?? true,
    hiddenFromDirectory: existing?.hiddenFromDirectory ?? false,
    extraAnswers: answers,
    role: "attendee",
    status: siteCheck ? "revoked" : wasCheck ? "active" : existing?.status || "active",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await store.upsertAttendeeProfile(profile);
  // A marked check joins no invite list, no contacts and no count of people.
  if (siteCheck) return { profile, duplicateBehavior: existing ? "updated_existing_email" : "created", siteCheck };
  // The VIP invite list is a pre-authorisation of the VIP CODE, never a bypass: an invited address
  // is issued the code under the version in force today, and a rotation takes it away again.
  await admitInvitedVip(input.eventId, { attendeeId: profile.attendeeId, name: profile.name, email: profile.email }).catch(() => undefined);
  // One person across events: the contact row keyed by email grows its events list instead of duplicating.
  await upsertContactFromProfile(profile);
  // Somebody signing up over a check's row is new: they count as new.
  return { profile, duplicateBehavior: existing && !wasCheck ? "updated_existing_email" : "created" };
}

/** "mysite.com" is a website; nobody should have to type the scheme. Empty stays empty. */
export function normalizeWebsite(value?: string | null): string | undefined {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, "")}`;
}
