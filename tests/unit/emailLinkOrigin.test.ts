import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Links that leave in an email. On 24 Dec 2026 the live reset and return emails pointed at
 * http://localhost:3000, which nobody could open.
 */
const outbox: Array<{ text?: string }> = [];
vi.mock("@/services/email/emailService", () => ({ sendEmail: async (m: { text?: string }) => { outbox.push(m); return { id: "m1", provider: "resend", status: "sent" }; } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "forged.example.test", "x-forwarded-host": "forged.example.test" }), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
vi.mock("@/lib/auth/passwordAuth", () => ({ PasswordAuth: class { async createPasswordReset() { return { token: "test-reset-token" }; } } }));

import { requestPasswordReset } from "@/lib/auth/actions";
import { emailLinkOrigin } from "@/lib/runtime/appBaseUrl";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { requestReturnLink } from "@/services/attendees/attendeeReturnService";
import { emailOwnerAboutRequest } from "@/services/events/requestEventFollowUp";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { resetGateAttemptsForTests } from "@/services/access/gateAttemptLimiter";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";

describe("links in emails on the live site with NEXT_PUBLIC_APP_URL unset", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-email-origin-"));
    vi.stubEnv("AGENCY_EVENT_OS_RUNTIME_STORE", "file");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
    resetGateAttemptsForTests();
    outbox.length = 0;
  });
  afterEach(() => { vi.unstubAllEnvs(); setRuntimeStoreForTests(undefined); resetGateAttemptsForTests(); fs.rmSync(tempDir, { recursive: true, force: true }); });

  it("the password reset link is on westpeek.live, whatever host the request claims", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const form = new FormData();
    form.set("email", "test@example.test");
    await expect(requestPasswordReset(form)).rejects.toThrow("redirect:/login?notice=password_reset_sent");
    expect(outbox[0]?.text).toContain("https://westpeek.live/reset-password?token=test-reset-token");
  });

  it("the attendee return link is on westpeek.live", async () => {
    await registerOrUpdateAttendee({ eventId: "event-email-origin", email: "test@example.test", name: "Test Person", company: "TEST", title: "TEST", reasonForAttending: "TEST" });
    vi.stubEnv("NODE_ENV", "production");
    await requestReturnLink({ eventId: "event-email-origin", email: "test@example.test", ip: "203.0.113.9" });
    expect(outbox.at(-1)?.text).toContain("https://westpeek.live/api/attendee-return?token=");
  });

  it("the owner's draft event link is on westpeek.live", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_REPLY_TO", "owner@example.test");
    await emailOwnerAboutRequest({ id: "request-test", name: "TEST Person", email: "test@example.test" } as Parameters<typeof emailOwnerAboutRequest>[0], { unchecked: false, draftEventId: "event-draft" });
    expect(outbox[0]?.text).toContain("Draft event: https://westpeek.live/app/events/event-draft");
  });

  it("a configured public origin wins, and local development still links to localhost", () => {
    expect(emailLinkOrigin({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://live.example.test/" })).toBe("https://live.example.test");
    expect(emailLinkOrigin({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).toBe("https://westpeek.live");
    expect(emailLinkOrigin({ NODE_ENV: "development" })).toBe("http://localhost:3000");
    expect(emailLinkOrigin({})).toBe("https://westpeek.live");
  });
});
