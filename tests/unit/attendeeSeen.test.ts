import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** "Came in" read 0 after a full show: only a video heartbeat ever set lastSeenAt. A venue page visit sets it now. */
const audits: Array<{ action: string; eventId: string; resourceId: string }> = [];
const state = { down: false, seen: [] as string[] };
vi.mock("@/services/runtime/runtimeStoreFactory", () => ({
  getRuntimeStore: () => ({
    markAttendeeSeen: async (eventId: string, sessionId: string) => {
      if (state.down) throw new Error("D1_ERROR");
      state.seen.push(`${eventId}:${sessionId}`);
    },
    appendAuditLog: async (log: { action: string; eventId: string; resourceId: string }) => { audits.push(log); },
  }),
}));

beforeEach(() => {
  audits.length = 0;
  state.down = false;
  state.seen.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("marking a registered person as come in", () => {
  it("saves it", async () => {
    const { recordAttendeeSeen } = await import("@/services/analytics/analyticsEventService");
    await recordAttendeeSeen("evt-1", "sess-1");
    expect(state.seen).toEqual(["evt-1:sess-1"]);
    expect(audits).toHaveLength(0);
  });

  it("marks the report incomplete when the save fails, and never throws", async () => {
    const { ANALYTICS_SAVE_FAILED, recordAttendeeSeen } = await import("@/services/analytics/analyticsEventService");
    state.down = true;
    await expect(recordAttendeeSeen("evt-1", "sess-1")).resolves.toBeUndefined();
    expect(audits).toEqual([expect.objectContaining({ action: ANALYTICS_SAVE_FAILED, eventId: "evt-1", resourceId: "sess-1" })]);
  });
});
