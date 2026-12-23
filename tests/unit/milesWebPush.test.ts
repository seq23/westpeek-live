import { describe, expect, it, vi } from "vitest";
import { encryptPush, fromBase64Url, generatePushKeys, isPushEndpoint, MAX_PLAINTEXT_BYTES, sendPush, vapidAuthorization } from "@/services/miles/webPush";
import { base64UrlEncode } from "@/lib/security/portableCrypto";
import type { MilesPushPhone } from "@/types/miles";

/** The message encryption against RFC 8291's own published example (section 5), byte for byte. */
const RFC = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  senderPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  senderPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const phone: MilesPushPhone = { id: "phone-1", endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: RFC.p256dh, auth: RFC.auth, label: "", addedBy: "", createdAt: "" };
const noWait = async () => undefined;

describe("web push", () => {
  it("encrypts RFC 8291's example to the RFC's exact body", async () => {
    const pub = fromBase64Url(RFC.senderPublic);
    const jwk = { kty: "EC", crv: "P-256", x: base64UrlEncode(pub.slice(1, 33)), y: base64UrlEncode(pub.slice(33)) };
    const algorithm = { name: "ECDH", namedCurve: "P-256" };
    const keyPair = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, algorithm, true, []),
      privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: RFC.senderPrivate }, algorithm, false, ["deriveBits"]),
    };
    expect(base64UrlEncode(await encryptPush(phone, "When I grow up, I want to be a watermelon", { salt: fromBase64Url(RFC.salt), keyPair }))).toBe(RFC.body);
  });

  it("never encrypts two alerts the same way, and refuses one too long for a push service", async () => {
    expect(base64UrlEncode(await encryptPush(phone, "hi"))).not.toBe(base64UrlEncode(await encryptPush(phone, "hi")));
    await expect(encryptPush(phone, "x".repeat(MAX_PLAINTEXT_BYTES + 1))).rejects.toThrow(/too long/);
  });

  it("signs for the push service's own origin, for less than a day, with a signature its public key verifies", async () => {
    const keys = await generatePushKeys();
    const now = Date.parse("2026-12-23T10:00:00Z");
    const header = await vapidAuthorization(phone.endpoint, keys, now);
    const [, token, k] = header.match(/^vapid t=(\S+), k=(\S+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [head, claims, signature] = token.split(".");
    const read = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    expect(read(head)).toEqual({ typ: "JWT", alg: "ES256" });
    expect(read(claims)).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://westpeek.live" });
    expect(read(claims).exp - now / 1000).toBeGreaterThan(0);
    expect(read(claims).exp - now / 1000).toBeLessThan(24 * 3600);
    const verifier = await crypto.subtle.importKey("raw", fromBase64Url(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
  });

  it("only ever calls a browser's own push service", () => {
    for (const good of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/Qx", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-by3p.notify.windows.com/w/?token=x"]) expect(isPushEndpoint(good, {}), good).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://fcm.googleapis.com.evil.example/x", "https://notpush.apple.com.evil/x", "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://169.254.169.254/latest", "http://localhost:9/x", "nonsense", ""]) expect(isPushEndpoint(bad, {}), bad).toBe(false);
  });

  it("allows the browser suite's local stand-in only when the app itself runs on localhost", () => {
    expect(isPushEndpoint("http://localhost:9/x", { PLAYWRIGHT_LOCAL_E2E: "1", NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).toBe(true);
    expect(isPushEndpoint("http://localhost:9/x", { PLAYWRIGHT_LOCAL_E2E: "1", NEXT_PUBLIC_APP_URL: "https://westpeek.live" })).toBe(false);
    expect(isPushEndpoint("http://127.0.0.1:9/x", { PLAYWRIGHT_LOCAL_E2E: "1", NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).toBe(false);
  });

  it("retries a busy service once, says when a phone is gone, and never retries a refusal", async () => {
    const keys = await generatePushKeys();
    const answers = (...codes: number[]) => vi.fn(async () => new Response(null, { status: codes.shift() ?? 500 })) as unknown as typeof fetch & { mock: { calls: Array<[string, RequestInit]> } };
    const busy = answers(503, 201);
    expect(await sendPush(phone, "{}", keys, busy, noWait)).toEqual({ ok: true });
    expect(busy.mock.calls).toHaveLength(2);
    const [, request] = busy.mock.calls[0];
    expect(request).toMatchObject({ method: "POST", redirect: "manual", headers: { "content-encoding": "aes128gcm", urgency: "high" } });
    const gone = answers(410);
    expect(await sendPush(phone, "{}", keys, gone, noWait)).toMatchObject({ ok: false, gone: true });
    const refused = answers(403, 201);
    expect(await sendPush(phone, "{}", keys, refused, noWait)).toMatchObject({ ok: false, gone: false, error: "push service answered 403" });
    expect(refused.mock.calls).toHaveLength(1);
    const down = vi.fn(async () => { throw new Error("no route"); }) as unknown as typeof fetch;
    expect(await sendPush(phone, "{}", keys, down, noWait)).toEqual({ ok: false, gone: false, error: "no route" });
    expect(down).toHaveBeenCalledTimes(2);
    const never = answers(201);
    expect(await sendPush({ ...phone, endpoint: "https://evil.example/x" }, "{}", keys, never, noWait)).toMatchObject({ ok: false, gone: true });
    expect(never.mock.calls).toHaveLength(0);
  });
});
