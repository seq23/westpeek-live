import { describe, expect, it } from "vitest";
import { AccessToken } from "livekit-server-sdk";
import { SignJWT } from "jose";
import { verifyLiveKitWebhook, liveKitWebhookKeyPair } from "@/lib/video/livekitWebhookAuth";

/**
 * The LiveKit webhook is verified by LiveKit's own WebhookReceiver: signature, issuer, a required
 * expiry and the sha256 hash of the posted body. The forgery that mattered: a viewer's own LiveKit
 * token is signed with the same project secret, so the old check let it post "ingress_ended".
 */
const KEY = "APIprojectkey";
const SECRET = "project-secret-0123456789-0123456789-abcdef";
const WH_KEY = "APIwebhookonly";
const WH_SECRET = "webhook-only-secret-0123456789-abcdef-xyz";
const body = JSON.stringify({ event: "ingress_ended", ingressInfo: { roomName: "evt-1-main-stage" } });
const env = { LIVEKIT_API_KEY: KEY, LIVEKIT_API_SECRET: SECRET };

async function sha256Base64(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(Array.from(new Uint8Array(digest), (b) => String.fromCharCode(b)).join(""));
}
async function webhookToken(opts: { key?: string; secret?: string; sha256?: string | null; ttl?: number | string } = {}) {
  const token = new AccessToken(opts.key ?? KEY, opts.secret ?? SECRET, { ttl: opts.ttl ?? 300 });
  if (opts.sha256 !== null) token.sha256 = opts.sha256 ?? (await sha256Base64(body));
  return token.toJwt();
}

describe("verifyLiveKitWebhook", () => {
  it("accepts what LiveKit sends: signed by the key, with the body hash and an expiry", async () => {
    expect(await verifyLiveKitWebhook(body, await webhookToken(), env)).toBe(true);
  });

  it("refuses a viewer's own LiveKit token (same secret, no body hash)", async () => {
    const viewer = new AccessToken(KEY, SECRET, { identity: "viewer-1", ttl: 300 });
    viewer.addGrant({ roomJoin: true, room: "evt-1-main-stage", canSubscribe: true });
    expect(await verifyLiveKitWebhook(body, await viewer.toJwt(), env)).toBe(false);
  });

  it("refuses a real token replayed with a different body", async () => {
    const forgedBody = JSON.stringify({ event: "ingress_started", ingressInfo: { roomName: "other-event-main-stage" } });
    expect(await verifyLiveKitWebhook(forgedBody, await webhookToken(), env)).toBe(false);
  });

  it("refuses an expired token", async () => {
    expect(await verifyLiveKitWebhook(body, await webhookToken({ ttl: -600 }), env)).toBe(false);
  });

  it("refuses a token with no expiry at all", async () => {
    const hash = await sha256Base64(body);
    const noExp = await new SignJWT({ sha256: hash }).setProtectedHeader({ alg: "HS256" }).setIssuer(KEY).sign(new TextEncoder().encode(SECRET));
    expect(await verifyLiveKitWebhook(body, noExp, env)).toBe(false);
  });

  it("refuses a token signed with another secret or issued by another key", async () => {
    expect(await verifyLiveKitWebhook(body, await webhookToken({ secret: "not-the-secret-0123456789-0123456789-abcd" }), env)).toBe(false);
    expect(await verifyLiveKitWebhook(body, await webhookToken({ key: "APIsomeoneelse" }), env)).toBe(false);
  });

  it("refuses a missing or garbage header, and an unconfigured server", async () => {
    expect(await verifyLiveKitWebhook(body, null, env)).toBe(false);
    expect(await verifyLiveKitWebhook(body, "not.a.jwt", env)).toBe(false);
    expect(await verifyLiveKitWebhook(body, await webhookToken(), {})).toBe(false);
  });

  it("uses the webhook-only key when set, so the project key no longer opens the webhook", async () => {
    const both = { ...env, LIVEKIT_WEBHOOK_API_KEY: WH_KEY, LIVEKIT_WEBHOOK_API_SECRET: WH_SECRET };
    expect(await verifyLiveKitWebhook(body, await webhookToken({ key: WH_KEY, secret: WH_SECRET }), both)).toBe(true);
    expect(await verifyLiveKitWebhook(body, await webhookToken(), both)).toBe(false);
  });

  it("a half-set webhook key never falls back to half of the project key", () => {
    expect(liveKitWebhookKeyPair({ ...env, LIVEKIT_WEBHOOK_API_KEY: WH_KEY })).toBeUndefined();
    expect(liveKitWebhookKeyPair({ ...env, LIVEKIT_WEBHOOK_API_SECRET: WH_SECRET })).toBeUndefined();
  });
});
