import { getCloudflareContext } from "@opennextjs/cloudflare";
import { randomId, sha256Hex } from "@/lib/security/portableCrypto";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { generatePushKeys, fromBase64Url, isPushEndpoint, sendPush, type PushResult } from "@/services/miles/webPush";
import type { MilesAlert, MilesPushKeys, MilesPushPhone } from "@/types/miles";

/**
 * The one alert channel to the producer's phone (panel, "Operator"): a client's ask or a show
 * problem, inside a minute, and nothing else. Every alert is a row with three times on it (raised,
 * taken by the push service, shown on a phone), so "under 60 seconds" is read, not claimed.
 */

/** The panel's bar for the phone alert. */
export const ALERT_BAR_SECONDS = 60;

export async function getPushKeys(): Promise<MilesPushKeys> {
  const store = getRuntimeStore();
  return (await store.getMilesPushKeys()) || store.createMilesPushKeys(await generatePushKeys());
}

export async function listActivePhones(): Promise<MilesPushPhone[]> {
  return (await getRuntimeStore().listMilesPhones()).filter((phone) => !phone.disabledAt);
}

const phoneIdFor = async (endpoint: string) => `phone-${(await sha256Hex(endpoint)).slice(0, 32)}`;

export async function addPhone(input: { endpoint: string; p256dh: string; auth: string; label: string; addedBy: string }, now = new Date()): Promise<{ ok: true; phone: MilesPushPhone } | { ok: false; error: string }> {
  const endpoint = String(input.endpoint || "");
  if (endpoint.length > 1024 || !isPushEndpoint(endpoint)) return { ok: false, error: "This browser's alert service is not one we can send to. Try Safari, Chrome, Edge or Firefox." };
  try {
    const key = fromBase64Url(input.p256dh);
    if (key.length !== 65 || key[0] !== 4 || fromBase64Url(input.auth).length !== 16) throw new Error("bad key");
  } catch {
    return { ok: false, error: "This browser gave an alert key we cannot read. Turn alerts off and on again." };
  }
  const phone: MilesPushPhone = { id: await phoneIdFor(endpoint), endpoint, p256dh: input.p256dh, auth: input.auth, label: input.label.replace(/\s+/g, " ").trim().slice(0, 60) || "Phone", addedBy: input.addedBy, createdAt: now.toISOString() };
  await getRuntimeStore().upsertMilesPhone(phone);
  return { ok: true, phone };
}

/** Switched off, never deleted. */
export async function turnOffPhone(endpoint: string, now = new Date()): Promise<boolean> {
  const store = getRuntimeStore();
  const id = await phoneIdFor(endpoint);
  const phone = (await store.listMilesPhones()).find((item) => item.id === id);
  if (!phone) return false;
  if (!phone.disabledAt) await store.upsertMilesPhone({ ...phone, disabledAt: now.toISOString() });
  return true;
}

export type AlertInput = Pick<MilesAlert, "kind" | "title" | "body" | "url"> & { eventId?: string; ticketId?: string };
type Sender = (phone: MilesPushPhone, payload: string, keys: MilesPushKeys) => Promise<PushResult>;

/**
 * Raise one alert on every phone that asked for them. Written before it is sent, so an alert that
 * reached nobody (no phone on, a push service down) is on the record with the reason.
 */
export async function sendAlert(input: AlertInput, send: Sender = sendPush, raisedAt = new Date()): Promise<MilesAlert> {
  const store = getRuntimeStore();
  const phones = await listActivePhones();
  const alert: MilesAlert = {
    id: randomId("alert"),
    eventId: input.eventId || "",
    kind: input.kind,
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 300),
    url: input.url,
    ticketId: input.ticketId,
    phones: phones.length,
    accepted: 0,
    lastError: phones.length ? undefined : "No phone has alerts turned on.",
    createdAt: raisedAt.toISOString(),
  };
  await store.setMilesAlert(alert);
  if (!phones.length) return alert;
  const keys = await getPushKeys();
  const payload = JSON.stringify({ id: alert.id, title: alert.title, body: alert.body, url: alert.url });
  const results = await Promise.all(phones.map(async (phone) => {
    const result = await send(phone, payload, keys);
    if (!result.ok && result.gone) await turnOffPhone(phone.endpoint).catch(() => undefined);
    return result;
  }));
  alert.accepted = results.filter((result) => result.ok).length;
  alert.sentAt = alert.accepted ? new Date().toISOString() : undefined;
  alert.lastError = results.map((result) => (result.ok ? "" : result.error)).find(Boolean) || undefined;
  return store.setMilesAlert(alert);
}

/**
 * Do this after the answer has gone back: a slow push service must never hold up the person who
 * asked, or the stage switch that raised the alert. In the Worker the request is kept alive for it;
 * under `next start` the process simply carries on. A failure is logged and never thrown.
 */
export function afterResponse(label: string, work: () => Promise<unknown>): void {
  const running = Promise.resolve().then(work).catch((error) => {
    console.error(`[miles] ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
  });
  try {
    getCloudflareContext().ctx.waitUntil(running);
  } catch {
    // Not in a Worker.
  }
}

/** Seconds from raised to shown on a phone; undefined until a phone has shown it. */
export function secondsToPhone(alert: Pick<MilesAlert, "createdAt" | "shownAt">): number | undefined {
  if (!alert.shownAt) return undefined;
  const seconds = (new Date(alert.shownAt).getTime() - new Date(alert.createdAt).getTime()) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : undefined;
}
