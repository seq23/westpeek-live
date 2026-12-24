import { beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_SAVE_FAILED, recordAnalyticsEvent } from "@/services/analytics/analyticsEventService";
import { buildEventReport, unsavedNote } from "@/services/reports/eventReport";

const store = vi.hoisted(() => ({ appendAnalyticsEvent: vi.fn(), appendAuditLog: vi.fn() }));
vi.mock("@/services/runtime/runtimeStoreFactory", () => ({ getRuntimeStore: () => store }));

const visit = { eventId: "event-one", kind: "attendee_joined_lobby" as const, subjectId: "a1", metadata: {} };
const show = { total: 0, segments: [] } as unknown as Parameters<typeof buildEventReport>[2];
const reportFrom = (auditLogs: unknown[]) => buildEventReport("event-one", {
  registrations: [], attendeeProfiles: [], attendeeSessions: [], analyticsEvents: [], attendeeLiveCapabilities: [], liveChatMessages: [], supportRequests: [],
  auditLogs: auditLogs as never,
}, show, []);

describe("a visitor count that cannot be saved is never silently lower", () => {
  beforeEach(() => {
    store.appendAnalyticsEvent.mockReset().mockResolvedValue(undefined);
    store.appendAuditLog.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("marks the event, and the report says it is incomplete", async () => {
    store.appendAnalyticsEvent.mockRejectedValue(new Error("store down"));
    await expect(recordAnalyticsEvent(visit)).resolves.toMatchObject({ kind: "attendee_joined_lobby" });
    expect(store.appendAuditLog).toHaveBeenCalledTimes(1);
    const mark = store.appendAuditLog.mock.calls[0][0];
    expect(mark).toMatchObject({ action: ANALYTICS_SAVE_FAILED, eventId: "event-one", visibility: "system_only" });
    const report = reportFrom([mark]);
    expect(report.unsaved).toBe(1);
    expect(report.hasData).toBe(true); // an empty-looking report would hide the loss
    expect(unsavedNote(report.unsaved)).toContain("At least 1 attendee action could not be saved");
  });

  it("keeps the mark while the whole store is down and writes it once when the store is back", async () => {
    store.appendAnalyticsEvent.mockRejectedValue(new Error("store down"));
    store.appendAuditLog.mockRejectedValue(new Error("store down"));
    await recordAnalyticsEvent(visit);
    store.appendAuditLog.mockReset().mockResolvedValue(undefined);
    store.appendAnalyticsEvent.mockResolvedValue(undefined);
    await recordAnalyticsEvent(visit);
    await recordAnalyticsEvent(visit);
    expect(store.appendAuditLog).toHaveBeenCalledTimes(1);
  });

  it("says nothing when every count was saved, or the mark belongs to another event", async () => {
    await recordAnalyticsEvent(visit);
    expect(store.appendAuditLog).not.toHaveBeenCalled();
    const report = reportFrom([{ eventId: "event-two", action: ANALYTICS_SAVE_FAILED }]);
    expect(report.unsaved).toBe(0);
    expect(unsavedNote(report.unsaved)).toBe("");
  });
});
