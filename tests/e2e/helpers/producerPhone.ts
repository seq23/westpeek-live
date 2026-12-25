import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "../fixtures";

/** RFC 8291 from the phone's side, on Node's own crypto. */
function decryptPush(body: Buffer, phone: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16);
  const senderKey = body.subarray(21, 21 + body[20]);
  const sealed = body.subarray(21 + body[20]);
  const hkdf = (key: Buffer, by: Buffer, info: Buffer | string, size: number) => Buffer.from(hkdfSync("sha256", key, by, info, size));
  const secret = hkdf(phone.computeSecret(senderKey), auth, Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), senderKey]), 32);
  const opener = createDecipheriv("aes-128-gcm", hkdf(secret, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(secret, salt, "Content-Encoding: nonce\0", 12));
  opener.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([opener.update(sealed.subarray(0, -16)), opener.final()]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
}

/**
 * The producer's phone: a real browser with a real service worker, and a stand-in push service. The
 * suite's headless shell refuses every notification, so this one is the full Chromium, which
 * `playwright install chromium` brings along; FULL_CHROMIUM_PATH points at another one on a laptop.
 */
export async function producerPhone() {
  const own = process.env.FULL_CHROMIUM_PATH;
  const browser = await chromium.launch(own ? { executablePath: own } : { channel: "chromium" });
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  const auth = randomBytes(16);
  const context = await browser.newContext();
  await context.grantPermissions(["notifications"]);
  const page = await context.newPage();
  const received: Array<{ headers: Record<string, string | string[] | undefined>; payload: string }> = [];
  let deliver: (payload: string) => Promise<void> = async () => { throw new Error("the service worker is not registered yet"); };

  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", async () => {
      try {
        const payload = decryptPush(Buffer.concat(chunks), keys, auth);
        received.push({ headers: request.headers, payload });
        response.writeHead(201).end();
        await deliver(payload);
      } catch (error) {
        received.push({ headers: request.headers, payload: `could not deliver: ${error}` });
        if (!response.headersSent) response.writeHead(400).end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  const endpoint = `http://localhost:${(server.address() as AddressInfo).port}/push/producer`;

  await page.addInitScript(({ endpoint, p256dh, auth }) => {
    let subscription: unknown = null;
    PushManager.prototype.subscribe = async function (options) {
      if (!options?.userVisibleOnly || (options.applicationServerKey as Uint8Array).length !== 65) throw new Error("bad subscribe options");
      subscription = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh, auth } }), unsubscribe: async () => { subscription = null; return true; } };
      return subscription as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => subscription as PushSubscription | null;
  }, { endpoint, p256dh: keys.getPublicKey().toString("base64url"), auth: auth.toString("base64url") });

  const cdp = await context.newCDPSession(page);
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const live = registrations.filter((entry) => !entry.isDeleted).pop();
    if (live) deliver = async (payload) => { await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(live.scopeURL).origin, registrationId: live.registrationId, data: payload }); };
  });
  await cdp.send("ServiceWorker.enable");
  return { page, received, close: async () => { await browser.close(); await new Promise((resolve) => server.close(resolve)); } };
}
