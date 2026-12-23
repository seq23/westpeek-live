/**
 * A redirect target a person (or a forged form) handed us, reduced to a path on THIS site or the
 * fallback. Used by every `next` / `returnTo` that ends in a redirect.
 *
 * Browsers read a backslash as a slash and drop tabs and line breaks inside a URL, so "/\evil.com",
 * "/\t/evil.com" and "//evil.com" all leave the site although each starts with "/". Percent-encoded
 * forms ("/%5Cevil.com", "/%2F/evil.com") are decoded first and judged the same way, a few rounds
 * deep, because an encoded value is often decoded again further down the road.
 *
 * Allowed: one leading "/", then anything that stays on the same origin once a URL parser has
 * resolved it. Refused: anything else, which returns `fallback`.
 */
const PLACEHOLDER_ORIGIN = "https://same-origin.invalid";
const MAX_LENGTH = 2048;

function leavesTheSite(candidate: string, round: number) {
  if (!candidate.startsWith("/")) return true;
  if (candidate.startsWith("//")) return true;
  if (/[\\\u0000-\u001f\u007f]/.test(candidate)) return true;
  if (round === 0 && /\s/.test(candidate)) return true; // a raw space is never in a link we made; "%20" is fine
  try {
    return new URL(candidate, PLACEHOLDER_ORIGIN).origin !== PLACEHOLDER_ORIGIN;
  } catch {
    return true;
  }
}

export function safeLocalPath(value: string | null | undefined, fallback: string): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > MAX_LENGTH) return fallback;
  let candidate = raw;
  for (let round = 0; round < 4; round += 1) {
    if (leavesTheSite(candidate, round)) return fallback;
    let decoded: string;
    try {
      decoded = decodeURIComponent(candidate);
    } catch {
      return fallback; // malformed percent-encoding: never guess what it was meant to be
    }
    if (decoded === candidate) return raw;
    candidate = decoded;
  }
  return fallback; // still changing after four decodes: refuse rather than trust it
}
