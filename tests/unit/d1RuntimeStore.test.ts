import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbClient } from "@/lib/d1/query";
import { D1RuntimeStore } from "@/services/runtime/d1RuntimeStore";
import type { RuntimeStore } from "@/services/runtime/runtimeStore";
import { createTestD1 } from "./helpers/d1";

/**
 * The production store against a REAL D1 (Miniflare / workerd SQLite) built from migrations-d1/.
 * Every RuntimeStore method is called at least once and its result checked against what was written
 * (round trip, JSON and boolean columns included). The last test reads the RuntimeStore interface
 * out of services/runtime/runtimeStore.ts and fails if any declared method was never exercised here,
 * so a method added later cannot ship untested against D1.
 */
const T0 = "2026-10-06T10:00:00.000Z";
const T1 = "2026-10-06T10:05:00.000Z";
const T2 = "2026-10-06T10:10:00.000Z";
const EVENT = "evt-d1";

let env: Awaited<ReturnType<typeof createTestD1>>;
let store: RuntimeStore;
const called = new Set<string>();

beforeAll(async () => {
  env = await createTestD1();
  const real = new D1RuntimeStore(createDbClient(env.db));
  store = new Proxy(real, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === "function") {
        called.add(String(prop));
        return value.bind(target);
      }
      return value;
    },
  }) as RuntimeStore;
}, 60_000);

afterAll(async () => {
  await env?.dispose();
});

describe("D1RuntimeStore against migrations-d1 on a real D1", () => {
  it("identifies itself as the d1 store", () => {
    expect(store.kind).toBe("d1");
  });

  it("appends the audit and v5/v6 event logs and reads them back in the snapshot", async () => {
    await store.appendAuditLog({ id: "audit-1", agencyId: "west-peek", eventId: EVENT, actorUserId: "owner", actorRole: "owner", action: "event_created", resourceType: "event", resourceId: EVENT, visibility: "internal_agency", createdAt: T0 });
    await store.appendAccessAttempt({ id: "acc-1", status: "access_granted", accessKind: "owner", eventId: EVENT, role: "owner", route: "/app", createdAt: T0 });
    await store.appendAnalyticsEvent({ id: "an-1", eventId: EVENT, kind: "registration_completed", subjectId: "a1", metadata: { source: "test", n: 2 }, createdAt: T0 } as never);
    await store.appendFallbackEvent({ id: "fb-1", eventId: EVENT, roomId: "main", roomType: "stage", provider: "daily", action: "manual_switch", actorRole: "crew", reason: "drill", createdAt: T0 });
    await store.appendIncident({ id: "inc-1", eventId: EVENT, title: "Audio", severity: "high", status: "open", ownerRole: "crew", details: "hum", createdAt: T0 });
    await store.appendSupportRequest({ id: "sup-1", eventId: EVENT, attendeeId: "a1", subject: "Cannot hear", status: "open", createdAt: T0 });
    await store.appendEmailEvent({ id: "em-1", eventId: EVENT, templateKey: "reminder", recipientSegment: "all", status: "sent", providerMessageId: "re_1", createdAt: T0 });
    await store.appendRegistration({ id: "reg-1", eventId: EVENT, attendeeEmailHash: "h1", status: "confirmed", displayName: "Ada", socialLinks: ["https://x.example/ada"], createdAt: T0 });
    await store.appendRunOfShowEvent({ id: "ros-1", eventId: EVENT, segmentId: "seg-1", action: "mark_live", actorRole: "crew", createdAt: T0 });
    const snapshot = await store.readSnapshot();
    expect(snapshot.auditLogs).toEqual([expect.objectContaining({ id: "audit-1", agencyId: "west-peek", eventId: EVENT, action: "event_created" })]);
    expect(snapshot.accessAttempts[0]).toMatchObject({ id: "acc-1", accessKind: "owner", status: "access_granted" });
    expect(snapshot.analyticsEvents[0]).toMatchObject({ id: "an-1", metadata: { source: "test", n: 2 } });
    expect(snapshot.fallbackEvents[0]).toMatchObject({ id: "fb-1", provider: "daily", action: "manual_switch" });
    expect(snapshot.incidentEvents[0]).toMatchObject({ id: "inc-1", severity: "high" });
    expect(snapshot.supportRequests[0]).toMatchObject({ id: "sup-1", attendeeId: "a1" });
    expect(snapshot.emailEvents[0]).toMatchObject({ id: "em-1", providerMessageId: "re_1" });
    expect(snapshot.registrations[0]).toMatchObject({ id: "reg-1", socialLinks: ["https://x.example/ada"] });
    expect(snapshot.runOfShowEvents[0]).toMatchObject({ id: "ros-1", action: "mark_live" });
  });

  it("keeps Miles's tickets, message log, phones, alerts and push keys (migration 0011)", async () => {
    const ask = { id: "miles-ask-1", eventId: "evt-miles", subject: "Five more minutes?", status: "open" as const, createdAt: T0, source: "miles" as const, askerRole: "sponsor" as const, askerKey: "sponsor-1", askerName: "Dana, Acme", topic: "question" as const, message: "Can we get five more minutes?", owner: "sequoia" as const, ownerName: "Sequoia", replyBy: T2 };
    await store.appendSupportRequest(ask);
    await store.appendSupportRequest({ id: "form-1", eventId: "evt-miles", subject: "Old form row", status: "open", createdAt: T1 });
    const rows = await store.listSupportRequests("evt-miles");
    expect(rows.map((row) => [row.id, row.source])).toEqual([["form-1", "form"], ["miles-ask-1", "miles"]]);
    expect(rows[1]).toMatchObject(ask);
    expect(await store.answerSupportRequest({ id: ask.id, eventId: "another-event", reply: "x", repliedBy: "x", repliedAt: T1 })).toBeUndefined();
    expect((await store.listSupportRequests("evt-miles"))[1].status).toBe("open");
    await store.markSupportRequestEmailNotSent({ id: ask.id, eventId: "another-event" });
    expect((await store.listSupportRequests("evt-miles"))[1].emailNotSent).toBeUndefined();
    await store.markSupportRequestEmailNotSent({ id: ask.id, eventId: "evt-miles" });
    expect((await store.listSupportRequests("evt-miles"))[1].emailNotSent).toBe(true);
    expect(await store.answerSupportRequest({ id: ask.id, eventId: "evt-miles", reply: "Let me check.", repliedBy: "Sequoia", repliedAt: T1 })).toMatchObject({ status: "resolved", reply: "Let me check.", repliedBy: "Sequoia", repliedAt: T1 });
    // The first answer stands: a second press reads it back and writes nothing over it.
    expect(await store.answerSupportRequest({ id: ask.id, eventId: "evt-miles", reply: "No.", repliedBy: "Scooter", repliedAt: T2 })).toMatchObject({ reply: "Let me check.", repliedBy: "Sequoia", repliedAt: T1 });

    const message = { id: "mm-1", eventId: "evt-miles", clientSlug: "west-peek", askerRole: "sponsor" as const, askerKey: "sponsor-1", button: "person" as const, note: "hi", reply: "Sent.", ticketId: ask.id, createdAt: T1 };
    await store.appendMilesMessage(message);
    expect(await store.listMilesMessages("evt-miles", 10)).toEqual([message]);
    expect(await store.listMilesMessages("another-event", 10)).toEqual([]);
    expect(await store.countMilesMessagesSince({ eventId: "evt-miles", askerKey: "sponsor-1", since: T0 })).toBe(1);
    expect(await store.countMilesMessagesSince({ eventId: "evt-miles", askerKey: "sponsor-1", since: T2 })).toBe(0);

    const phone = { id: "phone-1", endpoint: "https://fcm.googleapis.com/x", p256dh: "k", auth: "a", label: "iPhone", addedBy: "Owner", createdAt: T0 };
    await store.upsertMilesPhone(phone);
    await store.upsertMilesPhone({ ...phone, disabledAt: T1 });
    expect(await store.listMilesPhones()).toEqual([{ ...phone, disabledAt: T1 }]);

    const alert = { id: "alert-1", eventId: "evt-miles", kind: "client_ask" as const, title: "t", body: "b", url: "/app", phones: 1, accepted: 0, createdAt: T0 };
    await store.setMilesAlert(alert);
    expect(await store.markMilesAlertShown("alert-1", T1)).toBe(true);
    expect(await store.markMilesAlertShown("alert-1", T2)).toBe(true);
    expect(await store.markMilesAlertShown("alert-none", T2)).toBe(false);
    // The phone can say "shown" before the sender writes its own result: the first stamp survives.
    await store.setMilesAlert({ ...alert, accepted: 1, sentAt: T1 });
    expect((await store.listMilesAlerts(5))[0]).toMatchObject({ accepted: 1, sentAt: T1, shownAt: T1 });

    expect(await store.getMilesPushKeys()).toBeUndefined();
    const first = { publicKey: "pub-1", privateJwk: "{}", createdAt: T0 };
    expect(await store.createMilesPushKeys(first)).toEqual(first);
    expect(await store.createMilesPushKeys({ ...first, publicKey: "pub-2" })).toEqual(first);
  });

  it("holds Miles to his caps in one step, stops on the switch, and keeps client memory apart (migration 0012)", async () => {
    // As deployed: the agreed caps are stored, the cap in force is $0, and nothing can be reserved.
    expect(await store.getMilesAiSettings()).toEqual({ capLive: false, eventCap: 25_000_000, monthCap: 75_000_000, stopped: false });
    const call = (id: string, eventId: string, cost: number, month = "2026-12") => store.reserveMilesAiCall({ id, eventId, month, cost, createdAt: T0 });
    expect(await call("c0", "evt-a", 1)).toBe(false);
    await env.db.prepare("UPDATE miles_ai_settings SET cap_live = 1").bind().run();

    // Thirty calls at once at $1 each: the event's $25 holds exactly.
    const taken = await Promise.all(Array.from({ length: 30 }, (_, index) => call(`a${index}`, "evt-a", 1_000_000)));
    expect(taken.filter(Boolean)).toHaveLength(25);
    expect(await store.milesAiSpend({ eventId: "evt-a" })).toEqual({ cost: 25_000_000, calls: 25 });
    // Three full events reach the month's $75; a fourth event gets nothing, and a new month starts clean.
    expect(await call("b", "evt-b", 25_000_000)).toBe(true);
    expect(await call("c", "evt-c", 25_000_000)).toBe(true);
    expect(await call("d", "evt-d", 1)).toBe(false);
    expect(await call("d2", "evt-d", 1, "2027-01")).toBe(true);
    // What it really cost frees the rest of the reservation.
    await store.settleMilesAiCall({ id: "c", cost: 10_000, inputTokens: 900, outputTokens: 100, status: "done", settledAt: T1 });
    expect(await store.milesAiSpend({ month: "2026-12" })).toEqual({ cost: 50_010_000, calls: 27 });
    expect(await call("d3", "evt-d", 1)).toBe(true);

    await store.setMilesAiStopped({ stopped: true, changedBy: "Operator", changedAt: T1 });
    expect(await call("e", "evt-e", 1)).toBe(false);
    expect(await store.getMilesAiSettings()).toMatchObject({ capLive: true, stopped: true, changedBy: "Operator", changedAt: T1, eventCap: 25_000_000 });
    await store.setMilesAiStopped({ stopped: false, changedBy: "Owner", changedAt: T2 });
    expect(await call("e", "evt-e", 1)).toBe(true);

    expect(await store.claimMilesCapAlert("event:evt-a:80", T0)).toBe(true);
    expect(await store.claimMilesCapAlert("event:evt-a:80", T1)).toBe(false);
    // Two taps on one return link at the same moment: one row, one let in.
    const taps = await Promise.all([store.claimAttendeeReturn("hash-1", T0), store.claimAttendeeReturn("hash-1", T0)]);
    expect(taps.filter(Boolean)).toHaveLength(1);
    expect(await store.claimAttendeeReturn("hash-1", T1)).toBe(false);
    expect(await store.claimAttendeeReturn("hash-2", T1)).toBe(true);

    const memory = { id: "memory-1", clientId: "client-acme", eventId: "evt-a", eventName: "Acme Day", asked: "A longer panel", createdAt: T0 };
    await store.appendMilesClientMemory(memory);
    await store.appendMilesClientMemory({ ...memory, asked: "changed" });
    await store.appendMilesClientMemory({ ...memory, id: "memory-2", clientId: "client-other", asked: "Theirs" });
    expect(await store.listMilesClientMemory("client-acme", 10)).toEqual([memory]);
    expect(await store.listMilesMemoryClientIds()).toEqual(["client-acme", "client-other"]);
    expect(await store.deleteMilesClientMemory("")).toBe(0);
    expect(await store.deleteMilesClientMemory("client-other")).toBe(1);
    expect(await store.listMilesMemoryClientIds()).toEqual(["client-acme"]);
    expect(await store.listMilesClientMemory("client-acme", 10)).toEqual([memory]);
  });

  it("counts typed questions and free model calls in one step each (migration 0014)", async () => {
    const chat = (id: string, askerKey: string, addressKey: string, createdAt = T1) => ({ id, eventId: "evt-typed", askerRole: "speaker" as const, askerKey, addressKey, question: "where do I plug in?", reply: "", outcome: "pending" as const, model: "", ms: 0, createdAt });
    // Each limit is reached alone, so none of the three can hide behind another.
    const limits = { minuteSince: T0, perMinute: 2, daySince: T0, askerPerDay: 3, addressPerDay: 4 };
    const nextMinute = { ...limits, minuteSince: "2999-01-01T00:00:00.000Z" };
    expect(await store.claimMilesChat(chat("c1", "a", "ip"), limits)).toBe(true);
    expect(await store.claimMilesChat(chat("c2", "a", "ip"), limits)).toBe(true);
    expect(await store.claimMilesChat(chat("c3", "a", "ip"), limits)).toBe(false); // two this minute
    expect(await store.claimMilesChat(chat("c3b", "a", "ip"), nextMinute)).toBe(true);
    expect(await store.claimMilesChat(chat("c3c", "a", "ip"), nextMinute)).toBe(false); // the person's day
    expect(await store.claimMilesChat(chat("c4", "b", "ip"), limits)).toBe(true);
    expect(await store.claimMilesChat(chat("c5", "c", "ip"), limits)).toBe(false); // the address's day
    await store.finishMilesChat({ id: "c1", reply: "Stage left.", outcome: "answered", model: "m", ms: 12 });
    expect((await store.listMilesChats("evt-typed", 10)).find((row) => row.id === "c1")).toEqual({ ...chat("c1", "a", "ip"), reply: "Stage left.", outcome: "answered", model: "m", ms: 12 });

    const free = (id: string) => ({ id, eventId: "evt-typed", month: "2026-12", inputTokens: 100, outputTokens: 10, createdAt: T1 });
    const caps = { eventCalls: 10, daySince: T0.slice(0, 10), dayCalls: 10, dayNeurons: 250, neuronsPerInputToken: 1, neuronsPerOutputToken: 1 };
    expect(await store.reserveMilesFreeCall(free("miles-free-cf-1"), caps)).toBe(true);
    expect(await store.reserveMilesFreeCall(free("miles-free-cf-2"), caps)).toBe(true);
    expect(await store.reserveMilesFreeCall(free("miles-free-cf-3"), caps)).toBe(false); // 330 neurons is over 250
    expect(await store.reserveMilesFreeCall(free("miles-free-gm-4"), { ...caps, dayNeurons: 0 })).toBe(true);
    expect(await store.reserveMilesFreeCall(free("miles-free-gm-5"), { ...caps, dayNeurons: 0, eventCalls: 3 })).toBe(false);
    expect(await store.reserveMilesFreeCall(free("miles-free-gm-6"), { ...caps, dayNeurons: 0, dayCalls: 3 })).toBe(false);
  });

  it("counts typed questions and free model calls in one step each (migration 0014)", async () => {
    const chat = (id: string, askerKey: string, addressKey: string, createdAt = T1) => ({ id, eventId: "evt-typed", askerRole: "speaker" as const, askerKey, addressKey, question: "where do I plug in?", reply: "", outcome: "pending" as const, model: "", ms: 0, createdAt });
    // Each limit is reached alone, so none of the three can hide behind another.
    const limits = { minuteSince: T0, perMinute: 2, daySince: T0, askerPerDay: 3, addressPerDay: 4 };
    const nextMinute = { ...limits, minuteSince: "2999-01-01T00:00:00.000Z" };
    expect(await store.claimMilesChat(chat("c1", "a", "ip"), limits)).toBe(true);
    expect(await store.claimMilesChat(chat("c2", "a", "ip"), limits)).toBe(true);
    expect(await store.claimMilesChat(chat("c3", "a", "ip"), limits)).toBe(false); // two this minute
    expect(await store.claimMilesChat(chat("c3b", "a", "ip"), nextMinute)).toBe(true);
    expect(await store.claimMilesChat(chat("c3c", "a", "ip"), nextMinute)).toBe(false); // the person's day
    expect(await store.claimMilesChat(chat("c4", "b", "ip"), limits)).toBe(true);
    expect(await store.claimMilesChat(chat("c5", "c", "ip"), limits)).toBe(false); // the address's day
    await store.finishMilesChat({ id: "c1", reply: "Stage left.", outcome: "answered", model: "m", ms: 12 });
    expect((await store.listMilesChats("evt-typed", 10)).find((row) => row.id === "c1")).toEqual({ ...chat("c1", "a", "ip"), reply: "Stage left.", outcome: "answered", model: "m", ms: 12 });

    const free = (id: string) => ({ id, eventId: "evt-typed", month: "2026-12", inputTokens: 100, outputTokens: 10, createdAt: T1 });
    const caps = { eventCalls: 10, daySince: T0.slice(0, 10), dayCalls: 10, dayNeurons: 250, neuronsPerInputToken: 1, neuronsPerOutputToken: 1 };
    expect(await store.reserveMilesFreeCall(free("miles-free-cf-1"), caps)).toBe(true);
    expect(await store.reserveMilesFreeCall(free("miles-free-cf-2"), caps)).toBe(true);
    expect(await store.reserveMilesFreeCall(free("miles-free-cf-3"), caps)).toBe(false); // 330 neurons is over 250
    expect(await store.reserveMilesFreeCall(free("miles-free-gm-4"), { ...caps, dayNeurons: 0 })).toBe(true);
    expect(await store.reserveMilesFreeCall(free("miles-free-gm-5"), { ...caps, dayNeurons: 0, eventCalls: 3 })).toBe(false);
    expect(await store.reserveMilesFreeCall(free("miles-free-gm-6"), { ...caps, dayNeurons: 0, dayCalls: 3 })).toBe(false);
  });

  it("lets one check at a time send an email, retries a failure twice, and keeps the yeses (migration 0013)", async () => {
    // As deployed: no wording is approved and no check has run.
    expect(await store.listMilesApprovals()).toEqual([]);
    expect(await store.getMilesCheck()).toBeUndefined();
    const approval = { id: "speaker_call" as const, textHash: "hash-1", approved: true, changedBy: "Owner", changedAt: T0 };
    await store.setMilesApproval(approval);
    await store.setMilesApproval({ ...approval, approved: false, changedAt: T1 });
    expect(await store.listMilesApprovals()).toEqual([{ ...approval, approved: false, changedAt: T1 }]);

    const claim = (id: string, createdAt = T0) => store.claimMilesSend({ id, eventId: "evt-a", rung: "speaker-2h", createdAt });
    expect((await Promise.all(Array.from({ length: 10 }, () => claim("send-1")))).filter(Boolean)).toHaveLength(1);
    for (const attempts of [1, 2, 3]) {
      await store.settleMilesSend({ id: "send-1", status: "failed", reason: "503", updatedAt: T1 });
      expect((await store.listMilesSends("evt-a"))[0]).toEqual({ id: "send-1", eventId: "evt-a", rung: "speaker-2h", status: "failed", attempts, reason: "503", createdAt: T0, updatedAt: T1 });
      expect(await claim("send-1", T2)).toBe(attempts < 3);
    }
    expect(await claim("send-2")).toBe(true);
    await store.settleMilesSend({ id: "send-2", status: "sent", updatedAt: T1 });
    expect(await claim("send-2")).toBe(false);
    expect(await store.listMilesSends("evt-b")).toEqual([]);

    await store.setMilesCheck({ ranAt: T0, sent: 1, failed: 0, note: "" });
    await store.setMilesCheck({ ranAt: T1, sent: 0, failed: 2, note: "down" });
    expect(await store.getMilesCheck()).toEqual({ ranAt: T1, sent: 0, failed: 2, note: "down" });
  });

  it("keeps a per-event incident log with source, reporter and resolution (migration 0007)", async () => {
    await store.appendIncident({ id: "inc-2", eventId: EVENT, title: "Stage moved to Daily", severity: "critical", status: "open", ownerRole: "system", details: "auto", createdAt: T1, source: "automatic", reportedBy: "Logged by the app" });
    await store.appendIncident({ id: "inc-other", eventId: "evt-other", title: "Elsewhere", severity: "low", status: "open", ownerRole: "crew", details: "", createdAt: T2 });
    const log = await store.listIncidents(EVENT);
    expect(log.map((item) => item.id)).toEqual(["inc-2", "inc-1"]);
    expect(log[0]).toMatchObject({ source: "automatic", reportedBy: "Logged by the app", updatedAt: T1 });
    // A row appended without the new fields (the shape written before 0007) reads as a person's.
    expect(log[1]).toMatchObject({ id: "inc-1", source: "manual" });
    expect(await store.updateIncidentStatus({ id: "inc-2", eventId: EVENT, status: "resolved", updatedAt: T2 })).toMatchObject({ status: "resolved", resolvedAt: T2, updatedAt: T2 });
    expect(await store.updateIncidentStatus({ id: "inc-2", eventId: EVENT, status: "open", updatedAt: T2 })).toMatchObject({ status: "open", resolvedAt: undefined });
    // Another event's id cannot reach this event's incident.
    expect(await store.updateIncidentStatus({ id: "inc-2", eventId: "evt-other", status: "resolved", updatedAt: T2 })).toBeUndefined();
    expect((await store.listIncidents(EVENT))[0].status).toBe("open");
  });

  it("reads one event's run-of-show marks back, oldest first", async () => {
    await store.appendRunOfShowEvent({ id: "ros-2", eventId: EVENT, segmentId: "seg-1", action: "mark_complete", actorRole: "producer", createdAt: T2 });
    await store.appendRunOfShowEvent({ id: "ros-other", eventId: "evt-other", segmentId: "seg-9", action: "skip", actorRole: "producer", createdAt: T1 });
    expect((await store.listRunOfShowEvents(EVENT)).map((row) => [row.id, row.action])).toEqual([["ros-1", "mark_live"], ["ros-2", "mark_complete"]]);
  });

  it("keeps the show clock's presses per event, oldest first, and refuses an action the table does not know (migration 0010)", async () => {
    await store.appendShowTimerEvent({ id: "tmr-2", eventId: EVENT, segmentId: "seg-1", action: "pause", reason: "Mic fault", actorRole: "crew", createdAt: T2 });
    await store.appendShowTimerEvent({ id: "tmr-1", eventId: EVENT, segmentId: "seg-1", action: "start", reason: "Doors open", actorRole: "owner", createdAt: T1 });
    await store.appendShowTimerEvent({ id: "tmr-other", eventId: "evt-other", segmentId: "seg-9", action: "start", reason: "", actorRole: "owner", createdAt: T0 });
    expect((await store.listShowTimerEvents(EVENT)).map((row) => [row.id, row.action, row.reason])).toEqual([["tmr-1", "start", "Doors open"], ["tmr-2", "pause", "Mic fault"]]);
    // The diagnostic export reads the whole snapshot: every press is in it.
    expect((await store.readSnapshot()).showTimerEvents?.map((row) => row.id).sort()).toEqual(["tmr-1", "tmr-2", "tmr-other"]);
    await expect(store.appendShowTimerEvent({ id: "tmr-1", eventId: EVENT, segmentId: "seg-1", action: "start", reason: "", actorRole: "owner", createdAt: T2 })).rejects.toThrow();
    await expect(store.appendShowTimerEvent({ id: "tmr-bad", eventId: EVENT, segmentId: "seg-1", action: "explode" as never, reason: "", actorRole: "owner", createdAt: T2 })).rejects.toThrow();
  });

  it("keeps fallback, stage-stream and live-control state as JSON keyed by event and room", async () => {
    const fallback = { eventId: EVENT, roomType: "stage", activeProvider: "daily", nested: { list: [1, 2] } } as never;
    await store.setFallbackState(`${EVENT}:stage`, fallback);
    expect(await store.getFallbackState(`${EVENT}:stage`)).toEqual(fallback);
    await store.setFallbackState(`${EVENT}:stage`, { ...(fallback as object), activeProvider: "zoom" } as never);
    expect(await store.getFallbackState(`${EVENT}:stage`)).toMatchObject({ activeProvider: "zoom" });

    const stage = { eventId: EVENT, stageId: "main-stage", streamStatus: "live", hasEverStarted: true } as never;
    await store.setStageStreamState(`${EVENT}:main-stage`, stage);
    expect(await store.getStageStreamState(`${EVENT}:main-stage`)).toEqual(stage);
    await store.appendStageStreamEvent({ id: "sse-1", eventId: EVENT, stageId: "main-stage", signal: "go_live", createdAt: T0 } as never);
    await store.appendStageStreamEvent({ id: "sse-2", eventId: EVENT, stageId: "main-stage", signal: "ended", createdAt: T1 } as never);
    expect((await store.listStageStreamEvents(EVENT, "main-stage", 1)).map((e) => e.id)).toEqual(["sse-2"]);

    const capability = { eventId: EVENT, attendeeId: "a1", roomKind: "stage", roomId: "main", canJoinLiveStream: true, canPublishCamera: false, canPublishMicrophone: false, canShareScreen: false, approvedForStage: false, revoked: false, updatedAt: T0 } as never;
    await store.setAttendeeLiveCapability(`${EVENT}:stage:main:a1`, capability);
    expect(await store.getAttendeeLiveCapability(`${EVENT}:stage:main:a1`)).toEqual(capability);
    expect(await store.listAttendeeLiveCapabilities(EVENT)).toEqual([capability]);
    const control = { eventId: EVENT, roomKind: "stage", roomId: "main", globalCameraEnabled: false, globalMicrophoneEnabled: true, globalScreenShareEnabled: false, requestRequired: true, attendeeJoinRequiresApproval: false, emergencyPublishingDisabled: false, updatedAt: T0 } as never;
    await store.setAttendeeLiveControlState(`${EVENT}:stage:main`, control);
    expect(await store.getAttendeeLiveControlState(`${EVENT}:stage:main`)).toEqual(control);
  });

  it("round-trips attendee profiles, sessions, intents, opt-ins and permissions", async () => {
    const profile = { attendeeId: "a1", eventId: EVENT, emailHash: "h1", email: "ada@westpeek.ventures", extraAnswers: { why: "learn" }, name: "Ada", emailMasked: "a***@westpeek.ventures", company: "WP", title: "CTO", socialLinks: ["https://x.example/ada"], topicsOfInterest: ["ai"], networkingOptIn: true, hiddenFromDirectory: false, role: "attendee", status: "active", createdAt: T0, updatedAt: T1 } as never;
    await store.upsertAttendeeProfile(profile);
    await store.upsertAttendeeProfile({ ...(profile as object), attendeeId: "a2", emailHash: "h2", email: undefined, name: "Bo", updatedAt: T0 } as never);
    expect(await store.getAttendeeProfile(EVENT, "a1")).toMatchObject({ attendeeId: "a1", extraAnswers: { why: "learn" }, socialLinks: ["https://x.example/ada"], networkingOptIn: true, hiddenFromDirectory: false });
    expect((await store.getAttendeeProfileByEmailHash(EVENT, "h2"))?.attendeeId).toBe("a2");
    expect((await store.listAttendeeProfiles(EVENT)).map((p) => p.attendeeId)).toEqual(["a1", "a2"]);
    expect((await store.listAttendeeProfilesByEmailHash("h1")).map((p) => p.attendeeId)).toEqual(["a1"]);
    expect((await store.listAttendeeProfilesWithoutEmail()).map((p) => p.attendeeId)).toEqual(["a2"]);

    const session = { sessionId: "s1", attendeeId: "a1", eventId: EVENT, role: "attendee", status: "active", issuedAt: T0, expiresAt: T2, lastSeenAt: T1, clientBuildId: "b1", clientSubscribedTracks: 2, clientSurface: "venue" } as never;
    await store.upsertAttendeeSession(session);
    await store.upsertAttendeeSession({ ...(session as object), sessionId: "s2", lastSeenAt: undefined } as never);
    expect(await store.getAttendeeSession(EVENT, "s1")).toMatchObject({ sessionId: "s1", clientBuildId: "b1", clientSubscribedTracks: 2 });
    // Postgres ordering kept: newest heartbeat first, a session that never beat last.
    expect((await store.listAttendeeSessions(EVENT)).map((s) => s.sessionId)).toEqual(["s1", "s2"]);

    const intent = { id: "int-1", attendeeId: "a1", eventId: EVENT, plannedSessionIds: ["x"], plannedBreakoutIds: [], plannedSponsorBoothIds: ["b"], wantsSessionReminders: true, updatedAt: T0 };
    await store.upsertAttendeeAgendaIntent(intent);
    expect(await store.getAttendeeAgendaIntent(EVENT, "a1")).toEqual(intent);
    await store.appendSponsorLeadOptIn({ id: "opt-1", attendeeId: "a1", eventId: EVENT, sponsorBoothId: "b", allowedFields: ["email"], createdAt: T0 } as never);
    const permission = { id: "perm-1", attendeeId: "a1", eventId: EVENT, permissionKind: "chat", granted: false, grantedBy: "crew", reason: "spam", updatedAt: T0 } as never;
    await store.upsertAttendeePermission(permission);
    expect(await store.listAttendeePermissions(EVENT, "a1")).toEqual([permission]);
    const snapshot = await store.readSnapshot();
    expect(snapshot.sponsorLeadOptIns[0]).toMatchObject({ id: "opt-1", allowedFields: ["email"] });
    expect(snapshot.attendeeProfiles).toHaveLength(2);
  });

  it("keeps contacts across events, including the archive column", async () => {
    const contact = { email: "ada@westpeek.ventures", name: "Ada", company: "WP", title: "CTO", socialLinks: [], topicsOfInterest: ["ai"], hiddenFromDirectory: true, eventsAttended: [EVENT], firstSeenAt: T0, lastSeenAt: T1, updatedAt: T1 } as never;
    await store.upsertContact(contact);
    await store.upsertContact({ ...(contact as object), archivedAt: T2 } as never);
    expect(await store.getContact("ada@westpeek.ventures")).toMatchObject({ hiddenFromDirectory: true, eventsAttended: [EVENT], archivedAt: T2 });
    expect(await store.listContacts()).toHaveLength(1);
    await expect(store.probeContactsArchiveColumn()).resolves.toEqual({ ok: true });
  });

  it("stores event assets and suppliers, and detaches a supplier for real", async () => {
    const asset = { id: "as-1", eventId: EVENT, fileName: "deck.pdf", mimeType: "application/pdf", sizeBytes: 1200, storagePath: `${EVENT}/as-1/deck.pdf`, uploadedByKind: "operator", uploadedByLabel: "Op", visibility: "internal", status: "uploaded", createdAt: T0, updatedAt: T0 } as never;
    await store.upsertEventAsset(asset);
    await store.upsertEventAsset({ ...(asset as object), id: "as-2", archivedAt: T1, createdAt: T1 } as never);
    expect(await store.getEventAsset("as-1")).toMatchObject({ storagePath: `${EVENT}/as-1/deck.pdf`, sizeBytes: 1200 });
    expect((await store.listEventAssets(EVENT)).map((a) => a.id)).toEqual(["as-1"]);
    expect((await store.listEventAssets(EVENT, true)).map((a) => a.id)).toEqual(["as-2", "as-1"]);
    expect(await store.listAllEventAssets()).toHaveLength(1);

    const supplier = { id: "sup-a", kind: "vendor", name: "Caption Co", company: "Caption Co", roleOrService: "Captioning", email: "c@westpeek.ventures", phone: "", rateKind: "flat_fee", rateAmount: 500, notes: "", status: "booked", createdAt: T0, updatedAt: T0 } as never;
    await store.upsertSupplier(supplier);
    expect(await store.getSupplier("sup-a")).toMatchObject({ rateAmount: 500, status: "booked" });
    expect(await store.listSuppliers()).toHaveLength(1);
    await store.upsertSupplierEventLink({ id: "lnk-1", supplierId: "sup-a", eventId: EVENT, note: "hall B", createdAt: T0 });
    // supplier_id + event_id is unique: attaching twice updates the one link (every column, as the Postgres upsert did).
    await store.upsertSupplierEventLink({ id: "lnk-2", supplierId: "sup-a", eventId: EVENT, note: "hall C", createdAt: T1 });
    expect(await store.listSupplierEventLinks()).toEqual([expect.objectContaining({ id: "lnk-2", supplierId: "sup-a", note: "hall C" })]);
    await store.deleteSupplierEventLink("sup-a", EVENT);
    expect(await store.listSupplierEventLinks()).toEqual([]);
  });

  it("logs email sends, group sends and the unsubscribe list", async () => {
    await store.appendEmailSendLog({ id: "es-1", eventId: EVENT, workflowType: "reminder", recipientEmail: "ada@westpeek.ventures", subject: "Hi", provider: "resend", status: "sent", queuedAt: T0, sentAt: T1, sentBy: "owner" } as never);
    await store.appendEmailSendLog({ id: "es-2", workflowType: "reminder", recipientEmail: "bo@westpeek.ventures", subject: "Hi", provider: "resend", status: "failed", queuedAt: T1, failureReason: "bounce" } as never);
    expect((await store.listEmailSendLogs(EVENT)).map((l) => l.id)).toEqual(["es-1"]);
    expect((await store.listAllEmailSendLogs()).map((l) => l.id)).toEqual(["es-2", "es-1"]);
    await store.appendEmailGroupSend({ id: "gs-1", eventId: EVENT, audience: "registered", audienceLabel: "Registered", workflowType: "reminder", subject: "Hi", recipientCount: 2, sentCount: 1, failedCount: 1, suppressedCount: 0, createdAt: T0 } as never);
    expect((await store.listEmailGroupSends())[0]).toMatchObject({ id: "gs-1", recipientCount: 2 });
    await store.upsertEmailUnsubscribe({ email: "bo@westpeek.ventures", emailHash: "hb", unsubscribedAt: T0, unsubscribedSource: "one_click" } as never);
    expect(await store.getEmailUnsubscribe("bo@westpeek.ventures")).toMatchObject({ emailHash: "hb" });
    expect(await store.listEmailUnsubscribes()).toHaveLength(1);
  });

  it("saves, lists and deletes event templates", async () => {
    const template = { id: "tpl-1", name: "Webinar", description: "", format: "stage", eventType: "webinar", durationMinutes: 45, sessions: [{ title: "Intro", minutes: 5 }], registrationQuestions: ["Why?"], createdByLabel: "Owner", createdAt: T0, updatedAt: T0 } as never;
    await store.upsertEventTemplate(template);
    expect(await store.getEventTemplate("tpl-1")).toEqual(template);
    expect(await store.listEventTemplates()).toHaveLength(1);
    await store.deleteEventTemplate("tpl-1");
    expect(await store.getEventTemplate("tpl-1")).toBeUndefined();
  });

  it("keeps backup rooms and superseded codes", async () => {
    await store.setEventBackupRoom({ eventId: EVENT, stageId: "main-stage", zoomMeetingNumber: "123", googleMeetUrl: "https://meet.google.com/abc-defg-hij", updatedBy: "crew", updatedAt: T0 });
    expect(await store.getEventBackupRoom(EVENT, "main-stage")).toMatchObject({ zoomMeetingNumber: "123" });
    await store.appendSupersededCode({ id: "sc-1", eventId: EVENT, field: "join", code: "WPL-OLD", codeKey: "wplold", replacedAt: T0, reason: "rotate" } as never);
    await store.appendSupersededCode({ id: "sc-2", eventId: EVENT, field: "join", code: "WPL-OLD", codeKey: "wplold", replacedAt: T1, reason: "rotate" } as never);
    expect((await store.findSupersededCode("wplold"))?.id).toBe("sc-2");
    expect((await store.listSupersededCodes(EVENT)).map((c) => c.id)).toEqual(["sc-2", "sc-1"]);
  });

  it("runs live chat: post, moderate, delta-poll, clear, rate and moderation state", async () => {
    await store.appendLiveChatMessage({ id: "m1", eventId: EVENT, roomKind: "main_stage" as never, roomId: "main", attendeeId: "a1", displayName: "Ada", message: "hello", moderationStatus: "visible", createdAt: T0 });
    await store.appendLiveChatMessage({ id: "m2", eventId: EVENT, roomKind: "main_stage" as never, roomId: "main", attendeeId: "a2", displayName: "Bo", message: "spam", moderationStatus: "visible", createdAt: T1 });
    const hidden = await store.updateLiveChatMessageModeration({ id: "m2", eventId: EVENT, moderationStatus: "hidden", moderatedBy: "crew", moderatedAt: T2 });
    expect(hidden).toMatchObject({ id: "m2", moderationStatus: "hidden", moderatedBy: "crew" });
    expect((await store.listLiveChatMessages(EVENT, "main_stage", "main")).map((m) => m.id)).toEqual(["m1"]);
    expect((await store.listLiveChatMessages(EVENT, "main_stage", "main", { includeHidden: true })).map((m) => m.id)).toEqual(["m1", "m2"]);
    // The delta poll sees the hide (moderated_at after T1) though m2 was created at T1.
    expect((await store.listLiveChatMessagesSince(EVENT, "main_stage", "main", T1)).map((m) => m.id)).toEqual(["m2"]);
    expect((await store.listRecentLiveChatMessages(EVENT, 1)).map((m) => m.id)).toEqual(["m2"]);
    expect(await store.archiveLiveChatRoomMessages({ eventId: EVENT, roomKind: "main_stage", roomId: "main", archivedAt: T2, archivedBy: "crew" })).toBe(2);
    expect(await store.listLiveChatMessages(EVENT, "main_stage", "main", { includeHidden: true })).toEqual([]);

    const rate = { key: `${EVENT}:a1`, eventId: EVENT, attendeeId: "a1", recent: [T0], updatedAt: T0 } as never;
    await store.setLiveChatRateState(rate);
    expect(await store.getLiveChatRateState(`${EVENT}:a1`)).toEqual(rate);
    const moderation = { key: `${EVENT}:stage:main`, eventId: EVENT, roomKind: "stage", roomId: "main", scope: "room", locked: true, silenced: false, updatedBy: "crew", updatedAt: T0 } as never;
    await store.setLiveChatModerationState(moderation);
    expect(await store.getLiveChatModerationState(`${EVENT}:stage:main`)).toEqual(moderation);
    expect(await store.listLiveChatModerationStates(EVENT)).toEqual([moderation]);
  });

  it("keeps special guests and their event-scoped state", async () => {
    await store.upsertSpecialGuestProfile({ guestId: "g1", eventId: EVENT, role: "speaker", name: "Cy", company: "X", title: "Y", email: "cy@westpeek.ventures", createdAt: T0, updatedAt: T0 });
    await store.upsertSpecialGuestProfile({ guestId: "g2", eventId: EVENT, role: "sponsor", name: "Di", company: "X", title: "Y", createdAt: T1, updatedAt: T1 });
    expect(await store.getSpecialGuestProfile(EVENT, "g1")).toMatchObject({ email: "cy@westpeek.ventures" });
    expect((await store.listSpecialGuestProfiles(EVENT, "sponsor")).map((g) => g.guestId)).toEqual(["g2"]);
    await store.setEventGuestState({ key: `${EVENT}:speaker_stage:g1`, eventId: EVENT, kind: "speaker_stage", guestId: "g1", state: { status: "on_stage" }, updatedAt: T0 } as never);
    expect(await store.getEventGuestState(`${EVENT}:speaker_stage:g1`)).toMatchObject({ state: { status: "on_stage" } });
    expect(await store.listEventGuestStates(EVENT, "speaker_stage")).toHaveLength(1);
  });

  it("runs the speed-networking queue and matches", async () => {
    await store.upsertSpeedNetworkingEntry({ id: "q1", eventId: EVENT, attendeeId: "a1", displayName: "Ada", company: "", title: "", status: "waiting", joinedAt: T0, matchesCompleted: 0, updatedAt: T0 });
    expect(await store.getSpeedNetworkingEntry(EVENT, "a1")).toMatchObject({ status: "waiting" });
    expect(await store.listSpeedNetworkingEntries(EVENT)).toHaveLength(1);
    await store.upsertSpeedNetworkingMatch({ id: "mt1", eventId: EVENT, attendeeAId: "a1", attendeeBId: "a2", normalizedPairKey: "a1:a2", roomName: "r1", status: "active", startsAt: T0, expiresAt: T1 });
    expect(await store.getSpeedNetworkingMatch(EVENT, "mt1")).toMatchObject({ normalizedPairKey: "a1:a2" });
    expect(await store.listSpeedNetworkingMatches(EVENT)).toHaveLength(1);
  });

  it("creates runtime events and clients, and finds an event by id, slug or join code", async () => {
    const event = { id: "evt-rt", slug: "summit-rt", name: "Summit", format: "stage", eventType: "webinar", status: "draft", clientName: "West Peek", clientSlug: "west-peek", startAt: T0, endAt: T2, timezone: "America/Chicago", joinCode: "wpl-abc123", accessCodes: { crew: "c", speaker: "s", sponsor: "p", vip: "v", client: "k" }, registrationEnabled: true, registrationQuestions: [{ id: "q", label: "Why?" }], attendeeSessionDays: 3, branding: { color: "#000" }, sessions: [{ id: "s1", title: "Open" }], source: "runtime", createdBy: "owner", createdByLabel: "Owner", createdAt: T0, updatedAt: T0 } as never;
    await store.upsertRuntimeEvent(event);
    for (const key of ["evt-rt", "summit-rt", "wpl-abc123", "WPL-ABC123"]) expect((await store.getRuntimeEvent(key))?.id).toBe("evt-rt");
    expect(await store.getRuntimeEvent("nope")).toBeUndefined();
    // The or() filter never takes raw input: a value with a comma or operator is refused before SQL.
    expect(await store.getRuntimeEvent("x,id.neq.y")).toBeUndefined();
    expect((await store.getRuntimeEvent("evt-rt"))).toMatchObject({ registrationEnabled: true, branding: { color: "#000" }, attendeeSessionDays: 3 });
    expect(await store.listRuntimeEvents()).toHaveLength(1);
    await store.upsertRuntimeClient({ id: "cl-1", slug: "acme", name: "Acme", status: "active", createdBy: "owner", createdByLabel: "Owner", createdAt: T0, updatedAt: T0 });
    expect((await store.listRuntimeClients()).map((c) => c.id)).toEqual(["cl-1"]);
  });

  it("keeps agency settings, house defaults, event requests and how-it-works pages", async () => {
    const settings = { id: "west-peek", agencyName: "West Peek", primaryColor: "#111", accentColor: "#f60", members: [{ name: "A", email: "a@westpeek.ventures", role: "owner" }], updatedBy: "owner", updatedByLabel: "Owner", updatedAt: T0 } as never;
    await store.setAgencySettings(settings);
    expect(await store.getAgencySettings("west-peek")).toEqual(settings);
    const house = { id: "west-peek", fromEmail: "events@westpeek.live", replyToEmail: "hello@westpeek.live", logoStoragePath: "house/logo/l1/logo.png", logoFileName: "logo.png", defaultTimezone: "America/Chicago", defaultNetworkingMatchMinutes: 5, defaultAttendeeSessionDays: 3, defaultRegistrationQuestions: [{ id: "q", label: "Why?" }], livekitTier: "ship", starterTemplatesInstalledAt: T0, updatedBy: "owner", updatedByLabel: "Owner", updatedAt: T0 } as never;
    await store.setHouseDefaults(house);
    expect(await store.getHouseDefaults("west-peek")).toEqual(house);

    const request = { id: "req-1", name: "TEST ROW", email: "test@westpeek.ventures", company: "Test", state: "requested", confirmToken: "tok-1", priceAmountCents: 125000, createdAt: T0, updatedAt: T0 } as never;
    await store.upsertEventRequest(request);
    expect(await store.getEventRequest("req-1")).toMatchObject({ name: "TEST ROW", priceAmountCents: 125000 });
    expect((await store.getEventRequestByConfirmToken("tok-1"))?.id).toBe("req-1");
    expect(await store.getEventRequestByConfirmToken("")).toBeUndefined();
    expect(await store.listEventRequests()).toHaveLength(1);
    // The /request-event daily caps count rows by day, sender and bot check.
    await store.upsertEventRequest({ ...(request as object), id: "req-2", confirmToken: "tok-2", requesterIpHash: "ip-a", botCheck: "unchecked", createdAt: "2026-11-23T00:00:00.000Z" } as never);
    await store.upsertEventRequest({ ...(request as object), id: "req-3", confirmToken: "tok-3", requesterIpHash: "ip-a", botCheck: "passed", createdAt: "2026-11-23T00:00:00.000Z" } as never);
    expect(await store.getEventRequest("req-2")).toMatchObject({ requesterIpHash: "ip-a", botCheck: "unchecked" });
    expect(await store.countEventRequestsSince({ since: "2026-11-23T00:00:00.000Z" })).toBe(2);
    expect(await store.countEventRequestsSince({ since: "2026-11-23T00:00:00.000Z", requesterIpHash: "ip-a", botCheck: "unchecked" })).toBe(1);
    expect(await store.countEventRequestsSince({ since: "2026-11-23T00:00:00.001Z" })).toBe(0);
    expect(await store.countEventRequestsSince({ since: "2026-11-23T00:00:00.000Z", requesterIpHash: "ip-b" })).toBe(0);

    const page = { slug: "attendee", title: "How it works", intro: "Hi", body: "Body", updatedBy: "owner", updatedByLabel: "Owner", updatedAt: T0 } as never;
    await store.setHowItWorksPage(page);
    expect(await store.getHowItWorksPage("attendee" as never)).toEqual(page);
    expect(await store.listHowItWorksPages()).toEqual([page]);
  });

  it("surfaces a missing table as RuntimeSchemaMissingError by name, never as an empty list", async () => {
    const bare = await createTestD1({ migrate: false });
    try {
      const empty = new D1RuntimeStore(createDbClient(bare.db));
      await expect(empty.listRuntimeEvents()).rejects.toMatchObject({ name: "RuntimeSchemaMissingError", table: "runtime_events" });
      await expect(empty.appendAuditLog({ id: "x", agencyId: "a", actorUserId: "u", actorRole: "r", action: "a", resourceType: "t", resourceId: "i", visibility: "internal_agency", createdAt: T0 })).rejects.toThrow(/D1 runtime store failed: audit_logs/);
    } finally {
      await bare.dispose();
    }
  }, 30_000);

  it("exercised every method the RuntimeStore interface declares", () => {
    const source = fs.readFileSync("services/runtime/runtimeStore.ts", "utf8");
    const body = source.slice(source.indexOf("export interface RuntimeStore {"), source.indexOf("export function emptyRuntimeSnapshot"));
    const declared = Array.from(body.matchAll(/^\s{2}([a-zA-Z]+)\(/gm)).map((m) => m[1]);
    expect(declared.length).toBeGreaterThan(80);
    expect(declared.filter((name) => !called.has(name))).toEqual([]);
  });
});
