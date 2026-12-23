const fs = require("fs");

/**
 * Registration has to answer the owner's question (17 Sep 2026, from her own show on a phone): "what
 * if i registered already and was out, do i have to register again when i come back, how long does
 * my registration last if i exit? both on mobile and desktop?"
 *
 * Three things must stay true, and each of them has been quietly false before:
 *   1. the lifetime is a named, per-event value, and no sentence hard-codes it;
 *   2. a second device gets in only through a signed, expiring link emailed to the address (a typed email alone restores nothing), rate-limited, never saying who is registered;
 *   3. NOTHING PRIVILEGED crosses an unverified email — the restored session is stamped, and every
 *      privileged read checks the stamp. A guard that nothing calls is the defect this repo keeps
 *      producing, so the call sites are asserted one by one, not just the guard's existence.
 */
function read(file) { if (!fs.existsSync(file)) throw new Error(`Missing ${file}`); return fs.readFileSync(file, "utf8"); }
let examined = 0;
function check(file, tokens) { const body = read(file); examined += 1; const missing = tokens.filter((t) => !body.includes(t)); if (missing.length) throw new Error(`${file} missing: ${missing.join(" | ")}`); return body; }

// 1 · The lifetime is named, defaulted, clamped, and per-event.
// The 14-day floor moved to types/attendeeSession.ts on 16 Sep 2026 so the house default in
// Settings could read it without importing the policy service, which reads the event repository.
// It is still one named number, still re-exported from here, and still the only place it is written.
check("types/attendeeSession.ts", ["export const DEFAULT_ATTENDEE_SESSION_DAYS = 14", "export const MIN_ATTENDEE_SESSION_DAYS", "export const MAX_ATTENDEE_SESSION_DAYS"]);
const policy = check("services/attendees/attendeeSessionPolicy.ts", [
  "export { DEFAULT_ATTENDEE_SESSION_DAYS, MIN_ATTENDEE_SESSION_DAYS, MAX_ATTENDEE_SESSION_DAYS } from \"@/types/attendeeSession\"",
  "export const RETURN_HINT_DAYS",
  "export const EXPIRING_SOON_HOURS",
  "export function clampSessionDays",
  "export async function attendeeSessionDaysFor",
  "export function registeredForWords",
  "event?.attendeeSessionDays",
]);
if (!/\$\{dayWord\(days\)\}/.test(policy)) throw new Error("Copy must read the resolved lifetime, never a typed number.");

const session = check("services/attendees/attendeeSessionService.ts", [
  "attendeeSessionDaysFor(profile.eventId)",
  "sessionMaxAgeSeconds(days)",
  "export async function getAttendeeSessionStanding",
  "export async function currentAttendeeMayHoldPrivilege",
  'assurance: options?.assurance || "device_registered"',
]);
if (/SESSION_DAYS\s*=\s*\d/.test(session)) throw new Error("The session lifetime is a magic number again in attendeeSessionService.ts.");
if (!/maxAge: sessionMaxAgeSeconds\(days\)/.test(session)) throw new Error("The cookie must outlive the session, or an expired return meets a blank form.");

// The per-event value must actually reach the database, not stop at the type.
check("types/runtimeEvent.ts", ["attendeeSessionDays?: number"]);
check("services/runtime/d1RuntimeStore.ts", ["attendee_session_days: event.attendeeSessionDays ?? null", "attendeeSessionDays: row.attendee_session_days"]);
check("services/events/eventRepository.ts", ['"attendeeSessionDays"']);
{
  const failures = require("./lib/d1Schema").requireD1("runtime_events", ["  attendee_session_days INTEGER,"]);
  if (failures.length) throw new Error(failures.join("; "));
  examined += 1;
}

// 2 · The second device: one field, an emailed signed link, rate-limited, and silent about who is registered.
const restore = check("services/attendees/attendeeReturnService.ts", [
  "export async function requestReturnLink",
  "export async function redeemReturnToken",
  'gate: "attendee_return"',
  'takeGateAttempt({ ip: input.ip, scope: input.eventId, gate: "attendee_return" })',
  "getAttendeeProfileByEmailHash(input.eventId, emailHash)",
  "upsertContactFromProfile(profile)",
  'createAttendeeSession(profile, { assurance: "email_restored" })',
  "RETURN_LINK_MINUTES = 15",
  'if (!input.secret ||',
]);
if (/not registered|no such (attendee|email)|never registered/i.test(restore)) throw new Error("The return path must never say whether an address is registered.");
// The counter must run before the lookup's outcome is known, or a hit is a free oracle.
if (restore.indexOf("takeGateAttempt(") > restore.indexOf("getAttendeeProfileByEmailHash")) {
  throw new Error("Every attempt must be counted before the match is known, hit or miss.");
}
// The only session this path may create is the one after a verified link: not in the request half.
const requestHalf = restore.slice(restore.indexOf("export async function requestReturnLink"), restore.indexOf("export async function redeemReturnToken"));
if (requestHalf.includes("createAttendeeSession(")) throw new Error("Asking for a link must never create a session; only opening a verified link may.");
const action = check("lib/actions/attendeeReturnActions.ts", ["restoreRegistrationOnThisDeviceAction", "requestIpHash", "ensureRuntimeEvent(eventId)", "requestReturnLink(", "?sent=1`", "?wait=${outcome.retryInSeconds}"]);
if (/[?&]email=/.test(action)) throw new Error("The form action must not put the address in a URL.");
if (/createAttendeeSession|restoreAttendeeOnThisDevice/.test(action)) throw new Error("The form action must only ask for a link; it may not create a session.");
const route = check("app/api/attendee-return/route.ts", ["redeemReturnToken({ token })", "registration_restored_on_new_device", "safeLocalPath(", '"Cache-Control", "no-store"']);
if (/email: email|attendeeEmail|metadata: \{[^}]*\bemail\s*:[^}]*\}/.test(route.split("recordAnalyticsEvent({")[1] || "")) throw new Error("Analytics for a return must not carry the address.");

// 3 · The guard is called. Each privileged surface, named.
check("app/venue/[eventId]/lobby/page.tsx", ["currentAttendeeMayHoldPrivilege", "attendee && mayHoldPrivilege ? await vipStandingFor("]);
check("app/api/attendee-live/mine/route.ts", ["currentAttendeeMayHoldPrivilege", "identity && mayHoldPrivilege ? await getAttendeeLiveCapability("]);
const token = check("app/api/video/livekit-token/route.ts", ["currentAttendeeMayHoldPrivilege", "mayHoldPrivilege", "canAttendeePublishLive("]);
if (!/mayHoldPrivilege\s*\n?\s*\?\s*await canAttendeePublishLive/.test(token)) throw new Error("A restored session must never be handed a publishing grant.");
if (!/canPublishAudio: false, canPublishVideo: false, canShareScreen: false/.test(token)) throw new Error("The refused branch must be watch-only, not a silent pass-through.");

// The copy the guest actually reads, and the way back out of an expired session.
check("components/venue/RegistrationContinuityNote.tsx", ["getAttendeeSessionStanding", "registeredForWords(standing.days)", "SECOND_DEVICE_WORDS", "ReturningAttendeeForm", 'data-continuity-state']);
check("components/venue/ReturningAttendeeForm.tsx", ["restoreRegistrationOnThisDeviceAction", "returning-attendee-email", "Email me a link", "returning-attendee-sent"]);
check("components/venue/VenueLobbyDashboard.tsx", ["RegistrationContinuityNote", "justReturned"]);
check("components/venue/PublicEventPage.tsx", ["ReturningAttendeeForm", "registeredForWords(sessionDays)", "prefillEmail", "registration-lifetime-note"]);
check("app/events/[slug]/register/page.tsx", ["waitSeconds", "linkSent"]);
check("types/attendeeSession.ts", ["AttendeeSessionAssurance", '"email_restored"']);
check("tests/unit/registrationContinuity.test.ts", ["no privileged state crosses an unverified email", "cannot be used to enumerate who registered", "a typed email alone never restores", "matched and healed", "an expired session gets the way back"]);

if (examined < 16) throw new Error(`validate_registration_continuity examined only ${examined} files; it must not pass on an empty loop.`);
console.log(`validate_registration_continuity: PASS — ${examined} files examined; the lifetime is named and per-event, the second device needs an emailed signed link, and no privileged state crosses an unverified one.`);
