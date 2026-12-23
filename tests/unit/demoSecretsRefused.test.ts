import { afterEach, describe, expect, it, vi } from "vitest";
import registry from "@/deployment/env-var-registry.json";
import { getEnv } from "@/lib/env";
import { accessDefaultLines, assertNoDemoSecrets, checkDemoSecrets, DemoSecretInProductionError, demoSecretKeysInUse, productionDemoSecretKeys } from "@/lib/env/safeEnv";
import { POST } from "@/app/api/video/livekit-webhook/route";

/**
 * 22 Dec 2026 security scan: the public registry holds demo values; the app fell back to them and
 * accepted them. In production a secret equal to its demo value is refused with a named error,
 * and nothing falls back any more. Values are never printed.
 */
const demo = registry.demoDefaults as Record<string, string>;
const PROD = { NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://live.example.com" };

afterEach(() => vi.unstubAllEnvs());

describe("demo secrets in production", () => {
  it("refuses each published demo secret by name, without printing its value", () => {
    for (const key of ["CREW_ACCESS_PASSWORD", "OPERATOR_LAUNCHPAD_PASSWORD", "OWNER_MASTER_ACCESS_PASSWORD", "LIVEKIT_WEBHOOK_SECRET"]) {
      let thrown: unknown;
      try { assertNoDemoSecrets({ ...PROD, [key]: demo[key] }); } catch (error) { thrown = error; }
      expect(thrown, key).toBeInstanceOf(DemoSecretInProductionError);
      const message = (thrown as Error).message;
      expect(message).toContain("DEMO_SECRET_IN_PRODUCTION");
      expect(message).toContain(key);
      expect(message).not.toContain(demo[key]);
    }
  });

  it("accepts a private value, a missing value, and the demo value outside production", () => {
    expect(() => assertNoDemoSecrets({ ...PROD, CREW_ACCESS_PASSWORD: "a-private-value-1234" })).not.toThrow();
    expect(() => assertNoDemoSecrets({ ...PROD })).not.toThrow();
    expect(() => assertNoDemoSecrets({ NODE_ENV: "development", CREW_ACCESS_PASSWORD: demo.CREW_ACCESS_PASSWORD })).not.toThrow();
  });

  it("the local e2e opt-in is honoured only on localhost", () => {
    const local = { NODE_ENV: "production", CREW_ACCESS_PASSWORD: demo.CREW_ACCESS_PASSWORD, ALLOW_DEMO_SECRETS_FOR_LOCAL_E2E: "true" };
    expect(() => assertNoDemoSecrets({ ...local, NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).not.toThrow();
    expect(() => assertNoDemoSecrets({ ...local, NEXT_PUBLIC_APP_URL: "https://live.example.com" })).toThrow(/DEMO_SECRET_IN_PRODUCTION/);
    expect(() => assertNoDemoSecrets({ ...local, NEXT_PUBLIC_APP_URL: "" })).toThrow(/DEMO_SECRET_IN_PRODUCTION/);
  });

  it("env loading (getEnv) only WARNS in production: it names the keys, never prints a value, and never blocks", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CREW_ACCESS_PASSWORD", demo.CREW_ACCESS_PASSWORD);
    vi.stubEnv("OWNER_MASTER_ACCESS_PASSWORD", demo.OWNER_MASTER_ACCESS_PASSWORD);
    expect(() => getEnv()).not.toThrow();
    const printed = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(printed).toContain("DEMO_SECRET_IN_PRODUCTION");
    expect(printed).toContain("CREW_ACCESS_PASSWORD");
    expect(printed).not.toContain(demo.CREW_ACCESS_PASSWORD);
    expect(printed).not.toContain(demo.OWNER_MASTER_ACCESS_PASSWORD);
    warn.mockRestore();
  });

  it("the owner-console readout lists the demo keys by name and is empty once they are private", () => {
    expect(productionDemoSecretKeys({ ...PROD, CREW_ACCESS_PASSWORD: demo.CREW_ACCESS_PASSWORD, OPERATOR_LAUNCHPAD_PASSWORD: "private-value-123456" })).toEqual(["CREW_ACCESS_PASSWORD"]);
    expect(productionDemoSecretKeys({ ...PROD, CREW_ACCESS_PASSWORD: "private-value-123456" })).toEqual([]);
    expect(productionDemoSecretKeys({ NODE_ENV: "development", CREW_ACCESS_PASSWORD: demo.CREW_ACCESS_PASSWORD })).toEqual([]);
  });

  it("refuses only once the owner sets REFUSE_DEMO_SECRETS=true", () => {
    const env = { ...PROD, CREW_ACCESS_PASSWORD: demo.CREW_ACCESS_PASSWORD };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => checkDemoSecrets(env)).not.toThrow();
    expect(() => checkDemoSecrets({ ...env, REFUSE_DEMO_SECRETS: "true" })).toThrow(/DEMO_SECRET_IN_PRODUCTION/);
    expect(() => checkDemoSecrets({ ...PROD, CREW_ACCESS_PASSWORD: "private-value-123456", REFUSE_DEMO_SECRETS: "true" })).not.toThrow();
    warn.mockRestore();
  });

  it("the five demo event-code keys are not on the list: the app no longer reads them", () => {
    const keys = demoSecretKeysInUse(Object.fromEntries(Object.entries(demo)));
    expect(keys.filter((key) => key.startsWith("EVENT_DEMO_"))).toEqual([]);
  });

  it("a webhook signed with the demo secret is refused in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LIVEKIT_WEBHOOK_SECRET", demo.LIVEKIT_WEBHOOK_SECRET);
    const body = JSON.stringify({ event: "ingress_ended", eventId: "e1" });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(demo.LIVEKIT_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))).toString("hex");
    const answer = await POST(new Request("https://live.example.com/api/video/livekit-webhook", { method: "POST", body, headers: { "x-livekit-signature": mac } }));
    expect(answer.status).toBe(401);
  });

  it("the same signature with a private secret still works (the check is the demo value, not HMAC)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LIVEKIT_WEBHOOK_SECRET", "a-private-webhook-secret-0123456789");
    const body = JSON.stringify({ event: "something_else" });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("a-private-webhook-secret-0123456789"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))).toString("hex");
    const answer = await POST(new Request("https://live.example.com/api/video/livekit-webhook", { method: "POST", body, headers: { "x-livekit-signature": mac } }));
    expect(answer.status).toBe(200);
  });

  it("nothing falls back to the registry: the setup page lists placeholders, never demo values", () => {
    const lines = accessDefaultLines().join("\n");
    for (const key of ["CREW_ACCESS_PASSWORD", "OPERATOR_LAUNCHPAD_PASSWORD", "OWNER_MASTER_ACCESS_PASSWORD", "LIVEKIT_WEBHOOK_SECRET"]) expect(lines).not.toContain(demo[key]);
    expect(demoSecretKeysInUse({})).toEqual([]);
  });
});
