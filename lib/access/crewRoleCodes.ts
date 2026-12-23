import { codeKey, displayCode } from "@/lib/access/accessCodes";
import { CREW_ROLES } from "@/lib/auth/crewRolePermissions";
import type { V4CrewRole } from "@/types/v4";

/**
 * A crew role comes from the CODE, never from the form (22 Dec 2026 security scan: the crew form let
 * the sender pick executive_producer, and role codes could be worked out from the public join code).
 *
 * - The event's plain crew code opens the crew gate as `crew`, the lowest role (view-only). Codes
 *   issued before this change keep working, at that role, until the owner presses Regenerate.
 * - A role-bound code is `<crew code>-<TAG>-<MAC>`: the MAC is an HMAC-SHA256, keyed with the server's
 *   access secret, over the event, the crew code and the role. It cannot be worked out or edited to
 *   another role, and it dies when the crew code is regenerated (the MAC covers the crew code).
 */
const BASE32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAC_CHARS = 10;

function roleTag(role: V4CrewRole) {
  return role.replace(/[^a-z]/g, "").slice(0, 3).toUpperCase();
}

async function mac(secret: string, eventId: string, crewCode: string, role: V4CrewRole) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`crew-role|${eventId}|${codeKey(crewCode)}|${role}`)));
  let out = "";
  for (let index = 0; index < MAC_CHARS; index += 1) out += BASE32[bytes[index] % BASE32.length];
  return out;
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

/** The code that opens the crew gate as `role`; undefined when there is no secret or crew code to bind it to. */
export async function crewRoleCode(input: { eventId: string; crewCode: string | undefined; role: V4CrewRole; secret: string | undefined }): Promise<string | undefined> {
  if (!input.secret || !input.crewCode || !input.eventId) return undefined;
  if (input.role === "crew") return displayCode(input.crewCode);
  return `${displayCode(input.crewCode)}-${roleTag(input.role)}-${await mac(input.secret, input.eventId, input.crewCode, input.role)}`;
}

/** Which role a typed code opens, or undefined. Checks every role in constant time; never reads a form role. */
export async function roleForCrewCode(input: { eventId: string; crewCode: string | undefined; typed: string; secret: string | undefined }): Promise<V4CrewRole | undefined> {
  if (!input.secret || !input.crewCode || !input.eventId) return undefined;
  const typed = codeKey(input.typed);
  let found: V4CrewRole | undefined;
  for (const role of CREW_ROLES) {
    if (role === "crew") continue;
    const expected = await crewRoleCode({ ...input, role });
    if (expected && sameText(codeKey(expected), typed) && !found) found = role;
  }
  return found;
}

/**
 * The crew code a role-bound code was made from: `<crew code>-<TAG>-<MAC>` gives back `<crew code>`.
 * Used only to say "this code was replaced" about a host link whose crew code has since been rotated:
 * the caller must still check the old MAC (roleForCrewCode against the OLD crew code) before saying it.
 */
export function crewCodeBehindRoleCode(typed: string): string | undefined {
  const match = /^(.+)-([A-Za-z]{3})-([A-Za-z0-9]{10})$/.exec(String(typed || "").trim());
  return match ? match[1] : undefined;
}
