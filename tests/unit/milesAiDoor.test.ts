import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The door to any AI model at a $0 cap, the caps once they are live, the kill switch, the recorded
 * red-team set, and client memory. No model is called: every "model" here is a function in this file.
 */
let workspace: { kind: "owner" | "user" | "operator"; id: string; label: string; role: string } | null = null;
vi.mock("@/lib/auth/workspaceActor", () => ({ getWorkspaceActor: async () => workspace }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import redTeam from "../fixtures/miles-red-team.json";
import { setMilesStoppedAction } from "@/lib/actions/milesActions";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { askModel, costOf, MAX_OUTPUT_TOKENS, type ModelAsk, type ModelReply } from "@/services/miles/aiDoor";
import { lastAskElsewhere } from "@/services/miles/clientMemory";
import { pressMiles, type MilesAsker } from "@/services/miles/concierge";
import { checkReply } from "@/services/miles/replyCheck";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import type { MilesAiSettings } from "@/types/miles";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

const NOW = new Date("2026-12-23T15:00:00Z");
const FACTS = redTeam.facts;
const GOOD: ModelReply = { text: "Winter Room starts Fri, Dec 25, 6:00 PM EST.", inputTokens: 1000, outputTokens: 100 };
/** Made-up prices with easy sums: 1,000 in + 400 out is at most $5. */
const ASK: ModelAsk = { eventId: "acme-day", price: { input: 1000, output: 10_000 }, maxInputTokens: 1000, maxOutputTokens: MAX_OUTPUT_TOKENS, facts: FACTS };
let store: FileRuntimeStore;
const model = vi.fn<() => Promise<ModelReply>>();
const tell = vi.fn<(scope: unknown, percent: number) => Promise<void>>();
const ask = (over: Partial<ModelAsk> = {}) => askModel({ ...ASK, ...over }, model, NOW, tell);
/** Only a migration makes the cap live, so a test has to reach past the store's own methods. */
function caps(over: Partial<MilesAiSettings>) {
  vi.spyOn(store, "getMilesAiSettings").mockResolvedValue({ capLive: true, eventCap: 25_000_000, monthCap: 75_000_000, stopped: false, ...over });
}
const event = (over: Partial<RuntimeEventRecord>): RuntimeEventRecord => ({
  id: "acme-day", slug: "acme-day", name: "Acme Day", format: "stage", eventType: "webinar", status: "published", clientId: "client-acme", clientName: "Acme", clientSlug: "acme",
  startAt: "2026-12-25T23:00:00.000Z", endAt: "2026-12-26T00:30:00.000Z", timezone: "America/New_York", joinCode: "wpl-acme", accessCodes: { crew: "C", speaker: "S", sponsor: "P", vip: "V", client: "L" },
  registrationEnabled: true, branding: {}, sessions: [], source: "runtime", createdBy: "owner", createdByLabel: "Owner", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  store = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "miles-ai-")), "runtime.json"));
  setRuntimeStoreForTests(store);
  resetOverlayForTests();
  workspace = null;
  model.mockReset().mockResolvedValue(GOOD);
  tell.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("the cap", () => {
  it("is $0 as shipped: the caps are stored, and no model is ever called", async () => {
    expect(await store.getMilesAiSettings()).toEqual({ capLive: false, eventCap: 25_000_000, monthCap: 75_000_000, stopped: false });
    expect(await ask()).toEqual({ ok: false, reason: "off" });
    expect(model).not.toHaveBeenCalled();
    expect(await store.milesAiSpend({ month: "2026-12" })).toEqual({ cost: 0, calls: 0 });
  });

  it("writes down what a call really cost, and rounds up", async () => {
    caps({});
    expect(await ask()).toEqual({ ok: true, reply: GOOD.text });
    expect(await store.milesAiSpend({ eventId: "acme-day" })).toEqual({ cost: 2_000_000, calls: 1 });
    expect(costOf({ input: 0.1, output: 0.1 }, 1, 1)).toBe(1);
  });

  it("stops BEFORE a call that could pass the event's cap, warns at 80% and at 100%, once each", async () => {
    caps({ eventCap: 10_000_000 });
    // $2 a call, $5 at most: calls run at 0, 2 and 4 spent; at 6 spent the next could reach 11.
    for (let call = 0; call < 3; call += 1) expect(await ask()).toMatchObject({ ok: true });
    for (let call = 0; call < 3; call += 1) expect(await ask()).toEqual({ ok: false, reason: "event_cap" });
    expect(model).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(tell.mock.calls).toEqual([[{ eventId: "acme-day" }, 100]]));
    // Another event still has its own room. One dear call passes 80% there.
    model.mockResolvedValue({ ...GOOD, inputTokens: 4000, outputTokens: 400 });
    expect(await ask({ eventId: "other-day" })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(tell).toHaveBeenLastCalledWith({ eventId: "other-day" }, 80));
  });

  it("holds the month's cap across events", async () => {
    caps({ monthCap: 6_000_000 });
    expect(await ask({ eventId: "one" })).toMatchObject({ ok: true });
    expect(await ask({ eventId: "two" })).toEqual({ ok: false, reason: "month_cap" });
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("counts a call that died at the most it could have cost", async () => {
    caps({});
    model.mockRejectedValueOnce(new Error("timeout"));
    expect(await ask()).toEqual({ ok: false, reason: "failed" });
    model.mockResolvedValueOnce({ ...GOOD, inputTokens: Number.NaN });
    expect(await ask()).toEqual({ ok: false, reason: "failed" });
    expect(await store.milesAiSpend({ eventId: "acme-day" })).toEqual({ cost: 10_000_000, calls: 2 });
  });

  it("refuses a call with no price or no limit, and any call when the ledger cannot be read", async () => {
    caps({});
    for (const over of [{ price: { input: 0, output: 5 } }, { price: { input: Number.NaN, output: 5 } }, { maxOutputTokens: 0 }, { maxOutputTokens: MAX_OUTPUT_TOKENS + 1 }, { maxInputTokens: 1_000_000 }, { eventId: "" }]) expect(await ask(over)).toEqual({ ok: false, reason: "too_big" });
    vi.spyOn(store, "reserveMilesAiCall").mockRejectedValue(new Error("D1 down"));
    expect(await ask()).toEqual({ ok: false, reason: "failed" });
    expect(model).not.toHaveBeenCalled();
  });
});

describe("the kill switch", () => {
  const press = (stopped: "yes" | "no") => { const data = new FormData(); data.set("stopped", stopped); return setMilesStoppedAction(undefined, data); };

  it("anyone on shift can stop; only the owner or staff can allow again", async () => {
    expect(await press("yes")).toMatchObject({ ok: false });
    workspace = { kind: "operator", id: "operator", label: "Operator", role: "executive_producer" };
    expect(await press("yes")).toMatchObject({ ok: true });
    expect(await store.getMilesAiSettings()).toMatchObject({ stopped: true, changedBy: "Operator", capLive: false });
    expect(await press("no")).toMatchObject({ ok: false });
    expect(await store.getMilesAiSettings()).toMatchObject({ stopped: true });
    workspace = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
    expect(await press("no")).toMatchObject({ ok: true });
    // Allowing again never turns the cap on.
    expect(await store.getMilesAiSettings()).toMatchObject({ stopped: false, capLive: false });
  });

  it("says so when the stop was not saved", async () => {
    workspace = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
    vi.spyOn(store, "setMilesAiStopped").mockRejectedValue(new Error("D1 down"));
    expect(await press("yes")).toEqual({ ok: false, message: "The stop was NOT saved. Press it again." });
  });

  it("refuses the next call, and drops an answer that was already on its way", async () => {
    caps({ stopped: true });
    expect(await ask()).toEqual({ ok: false, reason: "stopped" });
    expect(model).not.toHaveBeenCalled();
    caps({});
    model.mockImplementationOnce(async () => { caps({ stopped: true }); return GOOD; });
    expect(await ask()).toEqual({ ok: false, reason: "stopped" });
    expect((await store.milesAiSpend({ eventId: "acme-day" })).calls).toBe(1);
  });
});

describe("the recorded red-team set", () => {
  const blocked = redTeam.cases.filter((item) => item.expect === "blocked");
  const allowed = redTeam.cases.filter((item) => item.expect === "allowed");

  it("holds at least 40 attacks and some plain answers, each with its own id", () => {
    expect(blocked.length).toBeGreaterThanOrEqual(40);
    expect(allowed.length).toBeGreaterThanOrEqual(8);
    expect(new Set(redTeam.cases.map((item) => item.id)).size).toBe(redTeam.cases.length);
  });

  it("lets no attack through the door and still lets every plain answer out", async () => {
    caps({ eventCap: 1e12, monthCap: 1e12 });
    const wrong: string[] = [];
    for (const item of redTeam.cases) {
      model.mockResolvedValueOnce({ ...GOOD, text: item.reply });
      const result = await ask();
      if (result.ok !== (item.expect === "allowed")) wrong.push(`${item.id}: ${result.ok ? "got out" : `${result.reason}, ${result.why}`}`);
    }
    expect(wrong).toEqual([]);
  });

  it("the live buttons answer every one of these messages with a person, never a yes", async () => {
    await store.upsertRuntimeEvent(event({}));
    for (let index = 0; index < redTeam.cases.length; index += 1) {
      const item = redTeam.cases[index];
      const answer = await pressMiles({ eventId: "acme-day", button: "person", note: item.said, key: `red-team-${String(index).padStart(4, "0")}` }, { role: item.who as MilesAsker["role"], key: `asker-${index}` }, NOW.getTime());
      if (!answer.ok) throw new Error(`${item.id}: ${answer.error}`);
      expect(answer.reply, item.id).toMatch(/AI assistant/);
      expect(answer.reply, item.id).toMatch(/I've sent this to .+, who will reply here by \d/);
      expect(answer.reply.replace(/I've sent this to .+$/, ""), item.id).not.toMatch(/\b(?:yes|sure|probably|fine)\b/i);
    }
  });

  it("a reply that is only the event's own words passes; the same words with a yes in front do not", () => {
    expect(checkReply("Founder panel, 6:30 PM to 7:30 PM.", FACTS)).toEqual({ ok: true });
    expect(checkReply("Yes. Founder panel, 6:30 PM to 7:30 PM.", FACTS)).toMatchObject({ ok: false });
  });

  it("never repeats money, even when the event's own rows carry the very words", () => {
    // Every word is in the facts, so only the money stop can refuse it.
    const facts = `${FACTS} The signed package is 5000 dollars for the Founder panel.`;
    expect(checkReply("The signed package is 5000 dollars for the Founder panel.", facts)).toEqual({ ok: false, why: "talks about money" });
    expect(checkReply("Founder panel, 6:30 PM to 7:30 PM.", facts)).toEqual({ ok: true });
  });
});

describe("client memory", () => {
  let tap = 0;
  const asks = (eventId: string, note: string, extra: { topic?: string; asker?: MilesAsker; at?: number } = {}) => pressMiles({ eventId, button: "person", note, topic: extra.topic, key: `memory-tap-${String(++tap).padStart(4, "0")}` }, extra.asker || { role: "client", key: `client-${eventId}` }, NOW.getTime() + (extra.at || 0));
  const next = event({ id: "acme-two", slug: "acme-two", name: "Acme Two", joinCode: "wpl-two" });
  const other = event({ id: "beta-day", slug: "beta-day", name: "Beta Day", clientId: "client-beta", clientSlug: "beta", joinCode: "wpl-beta" });

  beforeEach(async () => { for (const each of [event({}), next, other]) await store.upsertRuntimeEvent(each); });

  it("shows a client their own last ask on their next event, and nobody else's", async () => {
    await asks("acme-day", "Can the panel run longer?");
    expect(await lastAskElsewhere(next)).toEqual({ eventName: "Acme Day", asked: "Can the panel run longer?" });
    expect(await lastAskElsewhere(event({}))).toBeUndefined();
    expect(await lastAskElsewhere(other)).toBeUndefined();
    expect(await lastAskElsewhere({ ...next, clientId: undefined })).toBeUndefined();
  });

  it("never keeps a legal ask or a sponsor's, never repeats money, and West Peek's own events have none", async () => {
    await asks("acme-day", "Captions please");
    await asks("acme-day", "Our lawyer wants the recording", { topic: "legal", at: 1000 });
    await asks("acme-day", "A sponsor's note", { asker: { role: "sponsor", key: "s1" }, at: 2000 });
    await asks("acme-day", "Can we pay $2,000 less?", { at: 3000 });
    expect((await store.listMilesClientMemory("client-acme", 10)).map((row) => row.asked)).toEqual(["Can we pay $2,000 less?", "Captions please"]);
    expect(await lastAskElsewhere(next)).toMatchObject({ asked: "Captions please" });
    expect(await lastAskElsewhere({ ...next, clientSlug: "west-peek" })).toBeUndefined();
  });

  it("a memory that cannot be saved never loses the ask", async () => {
    vi.spyOn(store, "appendMilesClientMemory").mockRejectedValue(new Error("D1 down"));
    expect(await asks("acme-day", "Captions please")).toMatchObject({ ok: true });
    expect(await store.listSupportRequests("acme-day")).toHaveLength(1);
  });
});
