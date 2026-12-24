import { getV5AccessCookieSecret, getEnv } from "@/lib/env";
import { hmacSha256Base64Url, sha256Hex } from "@/lib/security/portableCrypto";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { maskEmail, upsertContactFromProfile } from "@/services/attendees/contactsService";
import { createAttendeeSession } from "@/services/attendees/attendeeSessionService";
import { takeGateAttempt } from "@/services/access/gateAttemptLimiter";
import { sendEmail } from "@/services/email/emailService";
import type { AttendeeProfile } from "@/types/attendeeRegistration";

/**
 * The second device. Somebody registered on a laptop at 9am, picks up their phone at 11 and opens
 * the same link: registration is per browser, so without this they meet an empty form and read it
 * as a bug (the owner, from her own show, 17 Sep 2026).
 *
 * They type the email they used. We send a one-time-looking link to THAT inbox; opening it on the
 * new device brings the registration back. A typed email alone never restores anything (23 Dec 2026
 * security fix: it let anyone who knew or guessed an address take over that person's profile on
 * their own device).
 *
 * THE LINK. Signed: `<eventId>.<attendeeId>.<expiry>.<mac>`, the MAC an HMAC-SHA256
 * over those three with the server's access secret and a purpose label, so it cannot be edited,
 * moved to another event or person, or used after FIFTEEN MINUTES. With no secret, nothing is signed
 * and nothing is sent: a missing key ends in "refused", never in a restored session.
 *
 * ONCE (24 Dec 2026). Opening the link changes nothing, because mail scanners open links before the
 * person does. The tap on the page it lands on claims the token's hash in one step, so two taps at the
 * same moment let one in. A claim that cannot be read or written lets nobody in.
 *
 * WHAT THE LINK MAY CLAIM. Still only what the person typed into the registration form. The session
 * is stamped `assurance: "email_restored"`; VIP standing is not shown, stage publishing is refused
 * and no video token carries publish rights. Privilege is device-bound; to hold it on this device
 * they enter the VIP code or ask the crew again.
 *
 * ENUMERATION. Asking for a link answers the same neutral "check your email" whether the address is
 * registered or not, and every ask counts against the gate whether it matched or not. The only
 * place an address is confirmed is the inbox that owns it.
 */
export type ReturnLinkOutcome =
  | { status: "asked" }
  | { status: "rate_limited"; retryInSeconds: number }
  | { status: "invalid" };

export type ReturnRedeemOutcome =
  | { status: "restored"; profile: AttendeeProfile }
  | { status: "refused"; reason: ReturnRefusal };

export type ReturnRefusal = "malformed" | "expired" | "bad_signature" | "no_secret" | "no_profile" | "used" | "store_down";

export const RETURN_LINK_MINUTES = 15;
const PURPOSE = "attendee-return|v1";

export function normalizeReturnEmail(value: string | undefined | null) {
  return String(value || "").trim().toLowerCase();
}

/** Fills in the raw address on a row that predates migration 0029, the same way registration does. */
function healedProfile(profile: AttendeeProfile, email: string, now: string): AttendeeProfile {
  return { ...profile, email, emailMasked: profile.emailMasked || maskEmail(email), updatedAt: now };
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

const SAFE_ID = /^[A-Za-z0-9_:-]{1,120}$/;

/** The signed token, or undefined when there is no secret to sign with. */
export async function signReturnToken(input: { eventId: string; attendeeId: string; expiresAtMs: number; secret: string | undefined }): Promise<string | undefined> {
  if (!input.secret || !SAFE_ID.test(input.eventId) || !SAFE_ID.test(input.attendeeId)) return undefined;
  const exp = String(Math.floor(input.expiresAtMs / 1000));
  const mac = await hmacSha256Base64Url(`${PURPOSE}|${input.eventId}|${input.attendeeId}|${exp}`, input.secret);
  return `${input.eventId}.${input.attendeeId}.${exp}.${mac}`;
}

export async function verifyReturnToken(input: { token: string; nowMs: number; secret: string | undefined }): Promise<{ ok: true; eventId: string; attendeeId: string } | { ok: false; reason: "malformed" | "expired" | "bad_signature" | "no_secret" }> {
  if (!input.secret) return { ok: false, reason: "no_secret" };
  const parts = String(input.token || "").split(".");
  if (parts.length !== 4 || String(input.token).length > 600) return { ok: false, reason: "malformed" };
  const [eventId, attendeeId, exp, mac] = parts;
  if (!SAFE_ID.test(eventId) || !SAFE_ID.test(attendeeId) || !/^\d{1,12}$/.test(exp) || !mac) return { ok: false, reason: "malformed" };
  const expected = await hmacSha256Base64Url(`${PURPOSE}|${eventId}|${attendeeId}|${exp}`, input.secret);
  if (!sameText(expected, mac)) return { ok: false, reason: "bad_signature" };
  if (Number(exp) * 1000 <= input.nowMs) return { ok: false, reason: "expired" };
  return { ok: true, eventId, attendeeId };
}

function appUrl() {
  return (getEnv().NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

/** One link a minute and five an hour to any one inbox, whoever asks and from wherever. */
export const RETURN_LINK_PER_MINUTE = 1;
export const RETURN_LINK_PER_HOUR = 5;

/**
 * The per-recipient send limit. The ledger is the keyed recent-timestamps row the runtime store
 * already keeps (the chat flood guard's table, under a `return-link:` key of its own: it holds only
 * a hash and times). An attempt is written down BEFORE the mail goes, so a slow or failing provider
 * cannot be used to send more. A store that cannot be read or written refuses: unsure is "do not mail".
 */
async function mayMailThisRecipient(store: ReturnType<typeof getRuntimeStore>, eventId: string, emailHash: string, now: Date): Promise<boolean> {
  const key = `return-link:${eventId}:${emailHash}`;
  try {
    const row = await store.getLiveChatRateState(key);
    const nowMs = now.getTime();
    const recent = (row?.recentPostsAt || []).map((at) => Date.parse(at)).filter((ms) => Number.isFinite(ms) && ms > nowMs - 3_600_000 && ms <= nowMs + 60_000);
    if (recent.filter((ms) => ms > nowMs - 60_000).length >= RETURN_LINK_PER_MINUTE) return false;
    if (recent.length >= RETURN_LINK_PER_HOUR) return false;
    const stamps = [now.toISOString(), ...recent.map((ms) => new Date(ms).toISOString())].slice(0, RETURN_LINK_PER_HOUR);
    await store.setLiveChatRateState({ key, eventId, attendeeId: emailHash, recentPostsAt: stamps, updatedAt: now.toISOString() });
    return true;
  } catch {
    return false;
  }
}

/**
 * "I already registered": counts the ask, and when the address is a registration for this event
 * emails it a link. The answer is `asked` either way, and also when the email could not be sent:
 * nothing about the outcome tells the asker whether the address is on the list.
 */
export async function requestReturnLink(input: { eventId: string; email: string; ip?: string; now?: Date }): Promise<ReturnLinkOutcome> {
  const email = normalizeReturnEmail(input.email);
  if (!input.eventId || !email.includes("@") || email.length > 254) return { status: "invalid" };

  // Counted whether or not it matches: a bucket that only counts misses is a free oracle for hits.
  const gate = await takeGateAttempt({ ip: input.ip, scope: input.eventId, gate: "attendee_return" });
  if (!gate.allowed) return { status: "rate_limited", retryInSeconds: gate.reason === "too_many" ? gate.retryInSeconds : 60 };

  const secret = getV5AccessCookieSecret();
  if (!secret) return { status: "asked" };
  // The limiter let this ask through only because it is down: nothing is mailed on that footing.
  if ("degraded" in gate && gate.degraded) return { status: "asked" };
  const store = getRuntimeStore();
  const emailHash = await sha256Hex(email);
  const existing = await store.getAttendeeProfileByEmailHash(input.eventId, emailHash).catch(() => undefined);
  if (!existing || existing.status !== "active") return { status: "asked" };

  const now = input.now || new Date();
  if (!(await mayMailThisRecipient(store, input.eventId, emailHash, now))) return { status: "asked" };
  const token = await signReturnToken({ eventId: input.eventId, attendeeId: existing.attendeeId, expiresAtMs: now.getTime() + RETURN_LINK_MINUTES * 60_000, secret });
  if (!token) return { status: "asked" };
  const link = `${appUrl()}/api/attendee-return?token=${encodeURIComponent(token)}`;
  const sent = await sendEmail({
    to: email,
    subject: "Your link back into the event",
    html: `<p>Someone asked to bring this registration onto another device.</p><p><a href="${link}">Open my registration</a></p><p>The link works for ${RETURN_LINK_MINUTES} minutes. If it was not you, ignore this email; nothing changes.</p>`,
    text: `Open my registration: ${link}\n\nThe link works for ${RETURN_LINK_MINUTES} minutes. If it was not you, ignore this email.`,
  }).catch(() => undefined);
  if (!sent || sent.status === "failed") return { status: "asked" };

  // The address was typed by the asker but the hash matched, so this stores nothing new about them.
  if (!existing.email) {
    const profile = healedProfile(existing, email, now.toISOString());
    await store.upsertAttendeeProfile(profile).catch(() => undefined);
    await upsertContactFromProfile(profile).catch(() => undefined);
  }
  return { status: "asked" };
}

/** Is this link worth offering the button for? Reads the token only: nothing is used up. */
export async function inspectReturnToken(token: string) {
  return verifyReturnToken({ token, nowMs: Date.now(), secret: getV5AccessCookieSecret() });
}

/** The person tapped the button: verify the link, use it up, and only then issue a session. */
export async function redeemReturnToken(input: { token: string; now?: Date }): Promise<ReturnRedeemOutcome> {
  const verdict = await verifyReturnToken({ token: input.token, nowMs: (input.now || new Date()).getTime(), secret: getV5AccessCookieSecret() });
  if (!verdict.ok) return { status: "refused", reason: verdict.reason };
  let profile: AttendeeProfile | undefined;
  try {
    profile = await getRuntimeStore().getAttendeeProfile(verdict.eventId, verdict.attendeeId);
  } catch {
    return { status: "refused", reason: "store_down" };
  }
  if (!profile || profile.status !== "active") return { status: "refused", reason: "no_profile" };
  let first: boolean;
  try {
    first = await getRuntimeStore().claimAttendeeReturn(await sha256Hex(input.token), (input.now || new Date()).toISOString());
  } catch {
    return { status: "refused", reason: "store_down" };
  }
  if (!first) return { status: "refused", reason: "used" };
  await createAttendeeSession(profile, { assurance: "email_restored" });
  return { status: "restored", profile };
}
