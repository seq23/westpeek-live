import { WebhookReceiver } from "livekit-server-sdk";

/**
 * LiveKit signs each webhook with a JWT in the Authorization header: signed with a project API
 * key/secret, issued by that key, with an expiry and a `sha256` claim holding the hash of the body.
 * `WebhookReceiver` (livekit-server-sdk, https://docs.livekit.io/home/server/webhooks/) checks all of
 * that: signature, issuer, expiry (required) and that the body hash matches what was posted.
 *
 * The old check accepted any token signed with the viewer-token secret, so a viewer's own LiveKit token
 * could post "ingress_ended" for any event. A viewer token has no `sha256` claim, so it now fails.
 *
 * Key: LIVEKIT_WEBHOOK_API_KEY / LIVEKIT_WEBHOOK_API_SECRET when set (a key used only for webhooks,
 * listed in the LiveKit server's own keys); otherwise the project key. Never throws: any doubt is false.
 */
export type LiveKitWebhookEnv = Record<string, string | undefined>;

export function liveKitWebhookKeyPair(env: LiveKitWebhookEnv): { key: string; secret: string } | undefined {
  const key = (env.LIVEKIT_WEBHOOK_API_KEY || env.LIVEKIT_API_KEY || "").trim();
  const secret = (env.LIVEKIT_WEBHOOK_API_SECRET || env.LIVEKIT_API_SECRET || "").trim();
  // A half-set webhook pair never falls back to the other half of the project pair.
  if (env.LIVEKIT_WEBHOOK_API_KEY && !env.LIVEKIT_WEBHOOK_API_SECRET) return undefined;
  if (env.LIVEKIT_WEBHOOK_API_SECRET && !env.LIVEKIT_WEBHOOK_API_KEY) return undefined;
  return key && secret ? { key, secret } : undefined;
}

export async function verifyLiveKitWebhook(body: string, authorization: string | null, env: LiveKitWebhookEnv = process.env): Promise<boolean> {
  const pair = liveKitWebhookKeyPair(env);
  const token = authorization?.replace(/^Bearer\s+/i, "").trim();
  if (!pair || !token) return false;
  try {
    await new WebhookReceiver(pair.key, pair.secret).receive(body, token);
    return true;
  } catch {
    return false;
  }
}
