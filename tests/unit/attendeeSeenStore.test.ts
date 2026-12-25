import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AttendeeSession } from "@/types/attendeeSession";

const session: AttendeeSession = { sessionId: "sess-1", attendeeId: "att-1", eventId: "evt-1", role: "attendee", status: "active", issuedAt: "2026-12-24T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z" };

describe("the file store marks a session seen", () => {
  it("sets the first time only, on that event's session only, and leaves a removed person removed", async () => {
    vi.stubEnv("AGENCY_EVENT_OS_RUNTIME_STORE_PATH", path.join(mkdtempSync(path.join(os.tmpdir(), "wpl-seen-")), "runtime.json"));
    const { FileRuntimeStore } = await import("@/services/runtime/fileRuntimeStore");
    const store = new FileRuntimeStore();
    await store.upsertAttendeeSession({ ...session, status: "revoked" });
    await store.markAttendeeSeen("evt-2", "sess-1", "2026-12-24T11:00:00Z");
    expect((await store.getAttendeeSession("evt-1", "sess-1"))?.lastSeenAt).toBeUndefined();
    await store.markAttendeeSeen("evt-1", "sess-1", "2026-12-24T11:00:00Z");
    await store.markAttendeeSeen("evt-1", "sess-1", "2026-12-24T12:00:00Z");
    const held = await store.getAttendeeSession("evt-1", "sess-1");
    expect(held?.lastSeenAt).toBe("2026-12-24T11:00:00Z");
    expect(held?.status).toBe("revoked");
    vi.unstubAllEnvs();
  });
});
