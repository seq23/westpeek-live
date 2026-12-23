import { base64UrlEncode } from "@/lib/security/portableCrypto";
import type { MilesPushKeys, MilesPushPhone } from "@/types/miles";

/**
 * Web Push with nothing but WebCrypto and fetch, so the Worker needs no package and no account:
 * the message is encrypted for one browser (RFC 8291, aes128gcm) and signed with the app's own key
 * (VAPID, RFC 8292). tests/unit/milesWebPush.test.ts runs the RFC's own published example.
 */
type Bytes = Uint8Array;

const encoder = new TextEncoder();
const utf8 = (text: string): Bytes => encoder.encode(text);
const RECORD_SIZE = 4096;
/** RFC 8291 section 4: what is left of a 4096-octet body after the header, one padding octet and the tag. */
export const MAX_PLAINTEXT_BYTES = 3993;
/** Who a push service may contact about this sender (RFC 8292 "sub"): the product's own site. */
const VAPID_SUBJECT = "https://westpeek.live";
const VAPID_HOURS = 12;

export function fromBase64Url(value: string): Bytes {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** One encrypted body for one browser. `fixed` exists for the RFC's example only; real calls never pass it. */
export async function encryptPush(phone: Pick<MilesPushPhone, "p256dh" | "auth">, plaintext: string, fixed?: { salt: Bytes; keyPair: CryptoKeyPair }): Promise<Bytes> {
  const message = utf8(plaintext);
  if (message.length > MAX_PLAINTEXT_BYTES) throw new Error("The alert is too long to push.");
  const theirKey = fromBase64Url(phone.p256dh);
  const authSecret = fromBase64Url(phone.auth);
  const salt = fixed?.salt || crypto.getRandomValues(new Uint8Array(16));
  const pair = fixed?.keyPair || ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const ourKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const theirPublic = await crypto.subtle.importKey("raw", theirKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirPublic }, pair.privateKey, 256));

  const secret = await hkdf(authSecret, shared, join(utf8("WebPush: info\0"), theirKey, ourKey), 32);
  const contentKey = await hkdf(salt, secret, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, secret, utf8("Content-Encoding: nonce\0"), 12);

  const aes = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, join(message, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = ourKey.length;
  return join(header, ourKey, sealed);
}

export async function generatePushKeys(now = new Date()): Promise<MilesPushKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    publicKey: base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    privateJwk: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
    createdAt: now.toISOString(),
  };
}

/** The Authorization header one push service accepts: signed for that service's origin, for a few hours. */
export async function vapidAuthorization(endpoint: string, keys: MilesPushKeys, now = Date.now()): Promise<string> {
  const head = base64UrlEncode(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = base64UrlEncode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + VAPID_HOURS * 3600, sub: VAPID_SUBJECT }));
  const key = await crypto.subtle.importKey("jwk", JSON.parse(keys.privateJwk) as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

/**
 * The endpoint comes from a browser, and this server then calls it, so only the browsers' own push
 * services are allowed. The local browser suite runs its own stand-in on localhost; that is allowed
 * only when the suite's flag is set AND the app itself is on localhost, which no deployment is.
 */
export function isPushEndpoint(endpoint: string, env: Record<string, string | undefined> = process.env): boolean {
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.username || url.password) return false;
  if (env.PLAYWRIGHT_LOCAL_E2E === "1" && url.protocol === "http:" && url.hostname === "localhost") {
    try { return new URL(env.NEXT_PUBLIC_APP_URL || "").hostname === "localhost"; } catch { return false; }
  }
  return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

export type PushResult = { ok: true } | { ok: false; gone: boolean; error: string };

const SEND_TIMEOUT_MS = 8_000;
const RETRY_AFTER_MS = 1_000;
/** A show alert is worthless late: the push service drops it after ten minutes. */
const TTL_SECONDS = 600;

/** Send to one browser. One retry for a busy or broken push service; a subscription that is gone says so. */
export async function sendPush(phone: MilesPushPhone, payload: string, keys: MilesPushKeys, fetcher: typeof fetch = fetch, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<PushResult> {
  if (!isPushEndpoint(phone.endpoint)) return { ok: false, gone: true, error: "not a browser push service" };
  let error = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await wait(RETRY_AFTER_MS);
    try {
      const response = await fetcher(phone.endpoint, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        headers: { authorization: await vapidAuthorization(phone.endpoint, keys), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(TTL_SECONDS), urgency: "high" },
        body: await encryptPush(phone, payload),
      });
      if (response.ok) return { ok: true };
      error = `push service answered ${response.status}`;
      if (response.status === 404 || response.status === 410) return { ok: false, gone: true, error };
      if (response.status !== 429 && response.status < 500) return { ok: false, gone: false, error };
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }
  return { ok: false, gone: false, error };
}
