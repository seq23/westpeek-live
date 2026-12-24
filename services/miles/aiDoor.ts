import { randomId } from "@/lib/security/portableCrypto";
import { getAgencySettings } from "@/services/agencies/agencySettingsService";
import { buildProductionEmailRequest, sendProductionEmail } from "@/services/email/productionEmailService";
import { afterResponse } from "@/services/miles/alerts";
import { appUrl, ownerEmail } from "@/services/miles/notifyOwner";
import { checkReply } from "@/services/miles/replyCheck";
import { MILES_STANDING_LINE } from "@/services/miles/voice";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { MilesAiSettings, MilesFreeLimits } from "@/types/miles";

/**
 * The one door between Miles and any AI model. Two routes through it:
 *
 * askFreeModel is what typed chat uses (chat.ts): free lanes only, a $0 ledger row, the same kill
 * switch, a ceiling on calls per event and per day, and the same reply check.
 *
 * askModel is the paid route. Nothing calls it, and until a migration makes the cap live, the cap in
 * force is $0 and it always says no.
 *
 * Paid, in order: the call is priced at the most it could cost; that amount is written to the ledger in the
 * same step that checks the kill switch, the event's cap and the month's cap; the model is asked; the
 * real cost replaces the reservation; the reply is checked (replyCheck.ts). Any "no" and any failure
 * means the caller uses the buttons, which need no model.
 */
export const MICRO = 1_000_000;
export const MAX_INPUT_TOKENS = 8_000;
export const MAX_OUTPUT_TOKENS = 400;

export const dollars = (cost: number) => `$${(cost / MICRO).toFixed(2)}`;
export const utcMonth = (now: Date) => now.toISOString().slice(0, 7);

/** Dollars per million tokens, from the vendor's price page. The caller names it; none is guessed here. */
export interface MilesModelPrice { input: number; output: number }

/** Rounded up: a fraction of a microdollar is never free. */
export function costOf(price: MilesModelPrice, inputTokens: number, outputTokens: number): number {
  return Math.ceil(inputTokens * price.input + outputTokens * price.output);
}

export interface ModelAsk {
  eventId: string;
  price: MilesModelPrice;
  /** The most this call may read and write. The caller passes the same output limit to the model. */
  maxInputTokens: number;
  maxOutputTokens: number;
  /** The event's own rows the model was shown: the reply may only use figures and names from here. */
  facts: string;
}
export interface ModelReply { text: string; inputTokens: number; outputTokens: number }
export type DoorResult =
  | { ok: true; reply: string }
  | { ok: false; reason: "off" | "stopped" | "event_cap" | "month_cap" | "too_big" | "failed" | "blocked"; why?: string };

const count = (value: number) => Number.isInteger(value) && value >= 0;

/** The cap in force: $0 until the cap is live. */
export function capsInForce(settings: MilesAiSettings | undefined) {
  return settings?.capLive ? { event: settings.eventCap, month: settings.monthCap } : { event: 0, month: 0 };
}

export async function askModel(ask: ModelAsk, call: () => Promise<ModelReply>, now = new Date(), tell: typeof tellPartners = tellPartners): Promise<DoorResult> {
  const priced = Number.isFinite(ask.price.input) && Number.isFinite(ask.price.output) && ask.price.input > 0 && ask.price.output > 0;
  if (!ask.eventId || !priced || !count(ask.maxInputTokens) || !count(ask.maxOutputTokens) || !ask.maxOutputTokens || ask.maxInputTokens > MAX_INPUT_TOKENS || ask.maxOutputTokens > MAX_OUTPUT_TOKENS) return { ok: false, reason: "too_big" };
  const store = getRuntimeStore();
  const month = utcMonth(now);
  const id = randomId("miles-call");
  const most = costOf(ask.price, ask.maxInputTokens, ask.maxOutputTokens);
  try {
    if (!(await store.reserveMilesAiCall({ id, eventId: ask.eventId, month, cost: most, createdAt: now.toISOString() }))) {
      // The step above decided; this only finds out why, for the log and the 100% warning.
      const settings = await store.getMilesAiSettings();
      if (!settings?.capLive) return { ok: false, reason: "off" };
      if (settings.stopped) return { ok: false, reason: "stopped" };
      const event = await store.milesAiSpend({ eventId: ask.eventId });
      const reason = event.cost + most > settings.eventCap ? "event_cap" : "month_cap";
      await warn(reason === "event_cap" ? { eventId: ask.eventId } : { month }, 100, tell, now);
      return { ok: false, reason };
    }
  } catch (error) {
    console.error(`[miles] ledger unreadable, no model call: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, reason: "failed" };
  }

  let answer: ModelReply;
  try {
    answer = await call();
    if (!count(answer.inputTokens) || !count(answer.outputTokens)) throw new Error("the model reported no token count");
  } catch (error) {
    // Nobody knows what it cost, so it counts at the most it could have.
    await store.settleMilesAiCall({ id, cost: most, inputTokens: 0, outputTokens: 0, status: "failed", settledAt: new Date().toISOString() }).catch(() => undefined);
    console.error(`[miles] model call failed: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, reason: "failed" };
  }
  try {
    await store.settleMilesAiCall({ id, cost: costOf(ask.price, answer.inputTokens, answer.outputTokens), inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, status: "done", settledAt: new Date().toISOString() });
    await warnAtEighty(ask.eventId, month, tell, now);
    // Stop was pressed while the model was thinking: what it said is not used.
    if ((await store.getMilesAiSettings())?.stopped !== false) return { ok: false, reason: "stopped" };
  } catch (error) {
    // The reservation still stands at its full amount, so the ledger can only be too high.
    console.error(`[miles] ledger not settled for ${id}: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, reason: "failed" };
  }
  const verdict = checkReply(answer.text, ask.facts);
  return verdict.ok ? { ok: true, reply: answer.text.trim() } : { ok: false, reason: "blocked", why: verdict.why };
}

export interface FreeAsk {
  eventId: string;
  /** Which free lane: it names the ledger row, and only Workers AI ("cf") is counted in neurons. */
  lane: "cf" | "gm";
  /** An estimate of what the call reads, and the output limit passed to the model. */
  inputTokens: number;
  outputTokens: number;
  limits: MilesFreeLimits;
  facts: string;
}
export type FreeResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "stopped" | "limit" | "too_big" | "failed" | "blocked"; why?: string };

/**
 * `call` asks the model. `read` turns what it said into the caller's value and, when that value has
 * words a person would see, hands them back as `reply`: they go out only past replyCheck.
 */
export async function askFreeModel<T>(ask: FreeAsk, call: () => Promise<ModelReply>, read: (text: string) => { value: T; reply?: string }, now = new Date()): Promise<FreeResult<T>> {
  if (!ask.eventId || !count(ask.inputTokens) || !count(ask.outputTokens) || !ask.outputTokens || ask.inputTokens > MAX_INPUT_TOKENS || ask.outputTokens > MAX_OUTPUT_TOKENS) return { ok: false, reason: "too_big" };
  const store = getRuntimeStore();
  const id = randomId(`miles-free-${ask.lane}`);
  try {
    if (!(await store.reserveMilesFreeCall({ id, eventId: ask.eventId, month: utcMonth(now), inputTokens: ask.inputTokens, outputTokens: ask.outputTokens, createdAt: now.toISOString() }, ask.limits))) {
      return { ok: false, reason: (await store.getMilesAiSettings())?.stopped === false ? "limit" : "stopped" };
    }
  } catch (error) {
    console.error(`[miles] ledger unreadable, no model call: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, reason: "failed" };
  }
  const settle = (status: "done" | "failed", inputTokens: number, outputTokens: number) => store.settleMilesAiCall({ id, cost: 0, inputTokens, outputTokens, status, settledAt: new Date().toISOString() });
  let value: T;
  let reply: string | undefined;
  try {
    const answer = await call();
    // No token count means nobody knows what it used, so the estimate stands.
    const counted = count(answer.inputTokens) && count(answer.outputTokens) && answer.inputTokens > 0;
    await settle("done", counted ? answer.inputTokens : ask.inputTokens, counted ? answer.outputTokens : ask.outputTokens);
    ({ value, reply } = read(answer.text));
    // Stop was pressed while the model was thinking: what it said is not used.
    if ((await store.getMilesAiSettings())?.stopped !== false) return { ok: false, reason: "stopped" };
  } catch (error) {
    await settle("failed", ask.inputTokens, ask.outputTokens).catch(() => undefined);
    console.error(`[miles] free model call failed: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, reason: "failed" };
  }
  if (reply !== undefined) {
    const verdict = checkReply(reply, ask.facts);
    if (!verdict.ok) return { ok: false, reason: "blocked", why: verdict.why };
  }
  return { ok: true, value };
}

type Scope = { eventId: string } | { month: string };

async function warnAtEighty(eventId: string, month: string, tell: typeof tellPartners, now: Date) {
  const store = getRuntimeStore();
  const settings = await store.getMilesAiSettings();
  if (!settings) return;
  if ((await store.milesAiSpend({ eventId })).cost >= settings.eventCap * 0.8) await warn({ eventId }, 80, tell, now);
  if ((await store.milesAiSpend({ month })).cost >= settings.monthCap * 0.8) await warn({ month }, 80, tell, now);
}

/** Once per cap and per mark, however many calls hit it. A warning that fails never changes an answer. */
async function warn(scope: Scope, percent: 80 | 100, tell: typeof tellPartners, now: Date) {
  const key = "eventId" in scope ? `event:${scope.eventId}:${percent}` : `month:${scope.month}:${percent}`;
  try {
    if (await getRuntimeStore().claimMilesCapAlert(key, now.toISOString())) afterResponse("cap warning", () => tell(scope, percent));
  } catch (error) {
    console.error(`[miles] cap warning ${key} not sent: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Scooter and Sequoia, by the addresses on the team list in Settings. No address there means no email. */
export async function tellPartners(scope: Scope, percent: 80 | 100): Promise<void> {
  const store = getRuntimeStore();
  const [settings, { agencyName }] = await Promise.all([store.getMilesAiSettings(), getAgencySettings()]);
  const event = "eventId" in scope ? await store.getRuntimeEvent(scope.eventId) : undefined;
  const cap = dollars(("eventId" in scope ? settings?.eventCap : settings?.monthCap) || 0);
  const what = "eventId" in scope ? `${cap} for ${event?.name || scope.eventId}` : `${cap} for ${scope.month}`;
  const eventId = "eventId" in scope ? scope.eventId : "miles-month";
  for (const owner of ["scooter", "sequoia"] as const) {
    const to = await ownerEmail(owner);
    if (!to) continue;
    const { log } = await sendProductionEmail(buildProductionEmailRequest({
      workflowType: "miles_cap",
      to,
      subject: percent === 100 ? `Miles's AI has stopped at its cap: ${what}` : `Miles's AI spend passed 80% of ${what}`,
      eventId,
      eventName: event?.name || agencyName,
      recipientName: owner === "scooter" ? "Scooter" : "Sequoia",
      summary: [percent === 100 ? "Miles is back to buttons and timers. The show runs as before, and nothing more is spent under this cap." : "Nothing has stopped. At the cap, Miles goes back to buttons and timers by himself.", MILES_STANDING_LINE].join("\n\n"),
      actionUrl: appUrl("/app/capacity"),
    }));
    await store.appendEmailSendLog({ ...log, id: `${log.id}-${owner}-${percent}`, eventId, sentBy: "Miles · AI producer" });
  }
}
