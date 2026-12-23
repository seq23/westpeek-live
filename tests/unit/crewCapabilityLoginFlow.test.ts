import { describe, expect, it } from "vitest";
import { canPerformCrewAction } from "@/lib/auth/v5RouteAuthorization";
import { createV5AccessCookie, readV5AccessCookie } from "@/lib/auth/productionAccess";
import { resolveCrewAccess } from "@/services/access/eventAccessResolver";
import type { V4CrewRole } from "@/types/v4";

const secret = "test-v5-cookie-secret-minimum-32-characters";

async function cookieFor(role: V4CrewRole, eventId?: string) {
  return readV5AccessCookie(await createV5AccessCookie({ kind: "crew", eventId, role, issuedAt: Date.now(), expiresAt: Date.now() + 10000 }, secret), secret);
}

describe("crew capability login flow", () => {
  it("the crew gate issues only the lowest role: a form cannot ask for a higher one", async () => {
    // The resolver takes no role from its caller: the role comes from the code (crewRoleCodes.test.ts).
    const access = await resolveCrewAccess(undefined);
    expect(access.ok).toBe(true);
    expect(access.role).toBe("crew");
    const payload = await cookieFor(access.role as V4CrewRole, access.eventId);
    expect(canPerformCrewAction(payload, "switch_video_fallback", access.eventId)).toBe(false);
  });

  it("a technical director cookie can operate fallback actions; support cannot switch fallback", async () => {
    const td = await cookieFor("technical_director", "evt-1");
    expect(canPerformCrewAction(td, "run_video_health_check", "evt-1")).toBe(true);
    expect(canPerformCrewAction(td, "switch_video_fallback", "evt-1")).toBe(true);
    const support = await cookieFor("support");
    expect(canPerformCrewAction(support, "switch_video_fallback")).toBe(false);
    expect(canPerformCrewAction(support, "log_incident")).toBe(true);
  });
});
