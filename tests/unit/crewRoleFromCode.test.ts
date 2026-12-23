import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.9" }),
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), set: (name: string, value: string) => { jar.set(name, value); }, delete: (name: string) => { jar.delete(name); } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { createEventRecord, findEventRecord } from "@/services/events/eventRepository";
import { resetGateAttemptsForTests } from "@/services/access/gateAttemptLimiter";
import { POST } from "@/app/api/production-access/crew/route";
import CrewAccessPage from "@/app/production-access/crew/page";
import { readV5AccessCookie } from "@/lib/auth/productionAccess";
import { derivedCodes } from "@/lib/access/accessCodes";
import { crewRoleCode, roleForCrewCode } from "@/lib/access/crewRoleCodes";
import { CREW_ROLES } from "@/lib/auth/crewRolePermissions";
import { setEventAccessCode } from "@/services/events/accessCodeService";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";

const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
const SECRET = "test-cookie-secret-test-cookie-secret";

function post(fields: Record<string, string>) {
  return new NextRequest("http://localhost/api/production-access/crew", { method: "POST", body: new URLSearchParams(fields), headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "203.0.113.9" } });
}
/** Posts the crew gate; returns where it sent them and the role inside the cookie it set (undefined = no cookie). */
async function enter(fields: Record<string, string>) {
  const answer = (await POST(post(fields))) as unknown as { headers: Headers; cookies: { getAll(): { name: string; value: string }[] } };
  const cookie = answer.cookies.getAll()[0];
  const payload = cookie ? await readV5AccessCookie(cookie.value, SECRET) : undefined;
  return { location: answer.headers.get("location") || "", role: payload?.role, eventId: (payload as { eventId?: string } | undefined)?.eventId };
}

/**
 * 22 Dec 2026 security scan (CRITICAL): the crew form let the sender pick its own role, including
 * executive_producer, and role codes could be worked out from the public join code. Now the role comes
 * from the code the server checks and the form's role is never read.
 */
describe("crew gate: the role comes from the code, never from the form", () => {
  let tempDir: string;
  let event: RuntimeEventRecord;
  beforeEach(async () => {
    jar.clear();
    resetGateAttemptsForTests();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-crew-role-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
    vi.stubEnv("OWNER_MASTER_ACCESS_PASSWORD", "owner-test-master-2027");
    vi.stubEnv("CREW_ACCESS_PASSWORD", "crew-test-password");
    vi.stubEnv("OPERATOR_LAUNCHPAD_PASSWORD", "operator-test-password");
    vi.stubEnv("V5_ACCESS_COOKIE_SECRET", SECRET);
    event = (await findEventRecord((await createEventRecord({ name: `Role gate ${Date.now()}`, when: "now" }, owner)).id))!;
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); setRuntimeStoreForTests(undefined); resetOverlayForTests(); fs.rmSync(tempDir, { recursive: true, force: true }); });

  const hostCode = async (e = event) => (await crewRoleCode({ eventId: e.id, crewCode: e.accessCodes.crew, role: "executive_producer", secret: SECRET }))!;

  it("a form that asks for executive_producer with the plain crew code gets the lowest role", async () => {
    const got = await enter({ eventCode: event.joinCode, password: event.accessCodes.crew, crewRole: "executive_producer" });
    expect(got.location).toMatch(/\/crew\/events\//);
    expect(got.role).toBe("crew");
  });

  it("the global crew password with a forged role also gets the lowest role", async () => {
    expect((await enter({ eventCode: event.joinCode, password: "crew-test-password", crewRole: "executive_producer" })).role).toBe("crew");
  });

  it("the host's role-bound code opens as host, and a form saying crew cannot lower or change it", async () => {
    const got = await enter({ eventCode: event.joinCode, password: await hostCode(), crewRole: "crew" });
    expect(got.role).toBe("executive_producer");
    expect(got.eventId).toBe(event.id);
  });

  it("a role code worked out from the public join code opens nothing", async () => {
    const stem = event.joinCode.replace(/^wpl-/i, "").toUpperCase();
    const worked = derivedCodes(stem);
    for (const guess of [worked.crew, worked.speaker, worked.client]) {
      const got = await enter({ eventCode: event.joinCode, password: guess, crewRole: "executive_producer" });
      expect(got.role).toBeUndefined();
      expect(got.location).toContain("error=invalid");
    }
  });

  it("an old event whose crew code was worked out from the join code still opens, but only as crew", async () => {
    const d = derivedCodes("OLDONE");
    await getRuntimeStore().upsertRuntimeEvent({ ...event, joinCode: d.join.toLowerCase(), accessCodes: { ...event.accessCodes, crew: d.crew } });
    resetOverlayForTests();
    const got = await enter({ eventCode: d.join, password: d.crew, crewRole: "executive_producer" });
    expect(got.role).toBe("crew");
  });

  it("an edited, other-event or rotated role-bound code is refused", async () => {
    const good = await hostCode();
    const edited = good.slice(0, -1) + (good.endsWith("A") ? "B" : "A");
    expect((await enter({ eventCode: event.joinCode, password: edited })).role).toBeUndefined();
    const retagged = good.replace("-EXE-", "-TEC-");
    expect((await enter({ eventCode: event.joinCode, password: retagged })).role).toBeUndefined();
    const other = (await findEventRecord((await createEventRecord({ name: `Other room ${Date.now()}`, when: "now" }, owner)).id))!;
    expect((await enter({ eventCode: other.joinCode, password: good })).role).toBeUndefined();
    await setEventAccessCode(event.id, "crew", { regenerate: true }, "owner");
    resetOverlayForTests();
    expect((await enter({ eventCode: event.joinCode, password: good })).role).toBeUndefined();
  });

  it("a host link whose crew code was rotated says this code was replaced; a forged one says invalid", async () => {
    const link = await hostCode();
    await setEventAccessCode(event.id, "crew", { regenerate: true }, "owner");
    resetOverlayForTests();
    const refused = await enter({ eventCode: event.joinCode, password: link });
    expect(refused.role).toBeUndefined();
    expect(refused.location).toContain("error=superseded");
    expect(refused.location).toContain("codeField=crew");
    // The old crew code with a guessed role suffix is not a link anyone was given: plain invalid, nothing revealed.
    const forged = link.slice(0, -1) + (link.endsWith("A") ? "B" : "A");
    const guess = await enter({ eventCode: event.joinCode, password: forged });
    expect(guess.location).toContain("error=invalid");
    expect(guess.location).not.toContain("superseded");
  });

  it("each role gets a different code, and without the server secret no role code is issued or read", async () => {
    const eventId = event.id; const crewCode = event.accessCodes.crew;
    const codes = await Promise.all(CREW_ROLES.map((role) => crewRoleCode({ eventId, crewCode, role, secret: SECRET })));
    expect(new Set(codes).size).toBe(CREW_ROLES.length);
    expect(await crewRoleCode({ eventId, crewCode, role: "executive_producer", secret: undefined })).toBeUndefined();
    expect(await roleForCrewCode({ eventId, crewCode, typed: codes[CREW_ROLES.indexOf("moderator")]!, secret: undefined })).toBeUndefined();
    expect(await roleForCrewCode({ eventId, crewCode, typed: codes[CREW_ROLES.indexOf("moderator")]!, secret: SECRET })).toBe("moderator");
    // bound to the event: the same crew code and secret on another event id opens nothing
    expect(await roleForCrewCode({ eventId: `${eventId}-other`, crewCode, typed: codes[CREW_ROLES.indexOf("moderator")]!, secret: SECRET })).toBeUndefined();
  });

  it("the gate page no longer offers a role to pick", async () => {
    const html = renderToStaticMarkup(await CrewAccessPage({ searchParams: Promise.resolve({ event: "demo", role: "executive_producer" }) }));
    expect(html).not.toContain('name="crewRole"');
    expect(html).not.toContain("crew-role-select");
    expect(html).toContain("crew-role-from-code");
  });
});
