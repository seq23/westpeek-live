import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), set: (name: string, value: string) => { jar.set(name, value); } }) }));
const outbox: Array<{ to: string | string[]; text?: string }> = [];
vi.mock("@/services/email/emailService", () => ({ sendEmail: async (m: { to: string | string[]; text?: string }) => { outbox.push(m); return { id: "m1", provider: "mock", status: "sent" }; } }));

import { GET } from "@/app/api/attendee-return/route";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { requestReturnLink } from "@/services/attendees/attendeeReturnService";
import { ATTENDEE_SESSION_COOKIE } from "@/services/attendees/attendeeSessionService";
import { resetGateAttemptsForTests } from "@/services/access/gateAttemptLimiter";

/** The link in the email is a real route: this opens it the way a phone would. */
const EVENT = "event-return-route";
const open = (token: string) => GET(new Request(`https://westpeek.live/api/attendee-return?token=${encodeURIComponent(token)}`));

describe("the emailed return link, through the real route", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-return-route-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
    resetGateAttemptsForTests();
    jar.clear();
    outbox.length = 0;
  });
  afterEach(() => { setRuntimeStoreForTests(undefined); resetGateAttemptsForTests(); fs.rmSync(tempDir, { recursive: true, force: true }); });

  async function mintedToken() {
    await registerOrUpdateAttendee({ eventId: EVENT, email: "ada@example.com", name: "Ada Lovelace", company: "Analytical Engines", title: "Founder", reasonForAttending: "To see the engine run" });
    await requestReturnLink({ eventId: EVENT, email: "ada@example.com", ip: "203.0.113.9" });
    return decodeURIComponent(/token=([^\s"&]+)/.exec(outbox[0]?.text || "")?.[1] || "");
  }

  it("a good link makes a session on this device and lands in the lobby, never cached", async () => {
    const response = await open(await mintedToken());
    expect(response.status).toBe(303);
    expect(new URL(response.headers.get("location")!).pathname).toBe(`/venue/${EVENT}/lobby`);
    expect(new URL(response.headers.get("location")!).origin).toBe("https://westpeek.live");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toContain(`${EVENT}.`);
  });

  it("an edited, empty or hostile token makes no session and never leaves the site", async () => {
    const good = await mintedToken();
    const [event, attendee, exp, mac] = good.split(".");
    for (const bad of ["", "x", `${event}.${attendee}.${exp}.${mac}x`, `${event}.other.${exp}.${mac}`, `//evil.com.${attendee}.${exp}.${mac}`, `\\evil.com.${attendee}.${exp}.${mac}`, `${event}/../../x.${attendee}.${exp}.${mac}`]) {
      const response = await open(bad);
      expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
      const target = new URL(response.headers.get("location")!);
      expect(target.origin).toBe("https://westpeek.live");
      expect(target.pathname).not.toMatch(/^\/\/|evil/);
    }
  });
});
