import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), set: (name: string, value: string) => { jar.set(name, value); }, delete: (name: string) => { jar.delete(name); } }) }));
const outbox: Array<{ to: string | string[]; text?: string }> = [];
vi.mock("@/services/email/emailService", () => ({ sendEmail: async (m: { to: string | string[]; text?: string }) => { outbox.push(m); return { id: "m1", provider: "mock", status: "sent" }; } }));

import { GET, POST } from "@/app/api/attendee-return/route";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { requestReturnLink } from "@/services/attendees/attendeeReturnService";
import { RETURN_LINK_COOKIE } from "@/lib/security/returnLink";
import { ATTENDEE_SESSION_COOKIE } from "@/services/attendees/attendeeSessionService";
import { resetGateAttemptsForTests } from "@/services/access/gateAttemptLimiter";

/** The link in the email is a real route: this opens it, then taps, the way a phone would. */
const EVENT = "event-return-route";
const open = (token: string) => GET(new Request(`https://westpeek.live/api/attendee-return?token=${encodeURIComponent(token)}`));
/** The button on the page the link lands on. The browser sends the cookie the opening left. */
const tap = () => POST(new Request("https://westpeek.live/api/attendee-return", { method: "POST", body: new URLSearchParams({ eventId: EVENT }) }));
/** What opening left behind on this browser: the route sets it on the response, the browser keeps it. */
function keep(response: Response) {
  const value = new RegExp(`${RETURN_LINK_COOKIE}=([^;]*)`).exec(response.headers.get("set-cookie") || "")?.[1];
  if (value) jar.set(RETURN_LINK_COOKIE, decodeURIComponent(value));
  return response;
}
const landed = (response: Response) => new URL(response.headers.get("location")!);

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

  it("opening the link signs nobody in and uses nothing up, so a mail scanner costs the guest nothing", async () => {
    const token = await mintedToken();
    await open(token);
    const response = keep(await open(token));
    expect(response.status).toBe(303);
    expect(landed(response).pathname).toBe(`/venue/${EVENT}/lobby`);
    expect(landed(response).searchParams.get("returnLink")).toBe("open");
    expect(landed(response).origin).toBe("https://westpeek.live");
    expect(landed(response).search).not.toContain(token.split(".")[3]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
    await tap();
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toContain(`${EVENT}.`);
  });

  it("the tap makes a session on this device, lands in the lobby, never cached", async () => {
    keep(await open(await mintedToken()));
    const response = await tap();
    expect(response.status).toBe(303);
    expect(landed(response).pathname).toBe(`/venue/${EVENT}/lobby`);
    expect(landed(response).searchParams.get("returned")).toBe("1");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toContain(`${EVENT}.`);
  });

  it("works once: the same link a second time makes no session and says it was used", async () => {
    const token = await mintedToken();
    keep(await open(token));
    await tap();
    jar.clear();
    keep(await open(token));
    const again = await tap();
    expect(landed(again).searchParams.get("returnLink")).toBe("used");
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
  });

  it("two taps at the same moment let one in", async () => {
    keep(await open(await mintedToken()));
    const both = await Promise.all([tap(), tap()]);
    expect(both.map((r) => landed(r).searchParams.get("returned") || landed(r).searchParams.get("returnLink")).sort()).toEqual(["1", "used"]);
  });

  it("when the used-link record cannot be read, nobody gets in and nothing says expired", async () => {
    keep(await open(await mintedToken()));
    const down = vi.spyOn(FileRuntimeStore.prototype, "claimAttendeeReturn").mockRejectedValue(new Error("d1 is down"));
    const response = await tap();
    down.mockRestore();
    expect(landed(response).searchParams.get("returnLink")).toBe("unchecked");
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
  });

  it("an expired link says expired, offers no button and keeps no token", async () => {
    const token = await mintedToken();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 17 * 60_000);
    const response = keep(await open(token));
    vi.useRealTimers();
    expect(landed(response).searchParams.get("returnLink")).toBe("expired");
    expect(jar.get(RETURN_LINK_COOKIE)).toBeUndefined();
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
  });

  it("a tap with nothing to check says the link did not work", async () => {
    const response = await tap();
    expect(landed(response).pathname).toBe(`/venue/${EVENT}/lobby`);
    expect(landed(response).searchParams.get("returnLink")).toBe("bad");
    expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
  });

  it("an edited, empty or hostile token makes no session and never leaves the site", async () => {
    const good = await mintedToken();
    const [event, attendee, exp, mac] = good.split(".");
    for (const bad of ["", "x", `${event}.${attendee}.${exp}.${mac}x`, `${event}.other.${exp}.${mac}`, `//evil.com.${attendee}.${exp}.${mac}`, `\\evil.com.${attendee}.${exp}.${mac}`, `${event}/../../x.${attendee}.${exp}.${mac}`]) {
      const response = keep(await open(bad));
      expect(jar.get(RETURN_LINK_COOKIE)).toBeUndefined();
      expect(landed(response).searchParams.get("returnLink") || "bad").toBe("bad");
      expect(jar.get(ATTENDEE_SESSION_COOKIE)).toBeUndefined();
      const target = new URL(response.headers.get("location")!);
      expect(target.origin).toBe("https://westpeek.live");
      expect(target.pathname).not.toMatch(/^\/\/|evil/);
    }
  });
});
