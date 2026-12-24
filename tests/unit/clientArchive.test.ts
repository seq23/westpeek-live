import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1 } from "./helpers/d1";
import { setD1ForTests } from "@/lib/d1/binding";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { archiveClientRecord, archiveEventRecord, createClientRecord, createEventRecord, findClientRecord, listClientRecords, restoreClientRecord, restoreEventRecord } from "@/services/events/eventRepository";

/**
 * The scam also made client rows, and nothing could put a client away. Archive keeps the row (and
 * everything under it); it is refused while the client still has an event in use.
 */

class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(`redirect:${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectSignal(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
let operator = true;
vi.mock("@/lib/auth/operatorRequestGuard", () => ({ requireOperatorAccessForRequest: async () => (operator ? { ok: true, actorRole: "platform_owner" } : { ok: false, error: "no" }) }));
const actor = { kind: "user" as const, id: "test", label: "test", role: "platform_owner" as const };
vi.mock("@/lib/auth/workspaceActor", async (original) => ({
  ...(await original<typeof import("@/lib/auth/workspaceActor")>()),
  requireWorkspaceActor: async () => actor,
}));

const ORIGINAL_ENV = { ...process.env };
let db: Awaited<ReturnType<typeof createTestD1>>;

beforeEach(async () => {
  db = await createTestD1();
  setD1ForTests(db.db);
  setRuntimeStoreForTests(undefined);
  process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "";
  operator = true;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
}, 30_000);

afterEach(async () => {
  setD1ForTests(undefined);
  setRuntimeStoreForTests(undefined);
  vi.restoreAllMocks();
  process.env = { ...ORIGINAL_ENV };
  await db.dispose();
});

const statusOf = async (id: string) => (await findClientRecord(id))?.status;
const count = async () => (await listClientRecords()).length;

describe("archiving a client", () => {
  it("is refused while it has an event that is not archived, then works, keeps the row and can be undone", async () => {
    const client = await createClientRecord({ name: "Smoke TEST Co" }, actor);
    const event = await createEventRecord({ name: "Smoke TEST show", when: "later", clientId: client.id }, actor);
    const before = await count();
    await expect(archiveClientRecord(client.id, actor)).rejects.toThrow("still has an event that is not archived");
    expect(await statusOf(client.id)).not.toBe("archived");
    await archiveEventRecord(event.id, actor);
    await archiveClientRecord(client.id, actor);
    expect(await statusOf(client.id)).toBe("archived");
    expect(await count()).toBe(before);
    await restoreClientRecord(client.id, actor);
    expect(await statusOf(client.id)).toBe("active");
  }, 30_000);

  it("a client in use again is restored: a new event names it, or one of its events comes back", async () => {
    const client = await createClientRecord({ name: "Smoke TEST Co" }, actor);
    const event = await createEventRecord({ name: "Smoke TEST show", when: "later", clientId: client.id }, actor);
    await archiveEventRecord(event.id, actor);
    await archiveClientRecord(client.id, actor);
    await restoreEventRecord(event.id, actor);
    expect(await statusOf(client.id)).toBe("active");

    await archiveEventRecord(event.id, actor);
    await archiveClientRecord(client.id, actor);
    const before = await count();
    await createEventRecord({ name: "Smoke TEST next", when: "later", clientName: "smoke test co" }, actor);
    expect(await statusOf(client.id)).toBe("active");
    expect(await count()).toBe(before);
  }, 30_000);

  it("a new event with the same name as an archived one still gets made, with its own join code", async () => {
    const first = await createEventRecord({ name: "Smoke TEST show", when: "later" }, actor);
    await archiveEventRecord(first.id, actor);
    const second = await createEventRecord({ name: "Smoke TEST show", when: "later" }, actor);
    expect(second.joinCode).not.toBe(first.joinCode);
  }, 30_000);
});

describe("the Archive and Restore buttons", () => {
  async function press(which: "archiveClientAction" | "restoreClientAction", clientId: string) {
    const actions = await import("@/lib/actions/eventWorkspaceActions");
    const data = new FormData();
    data.set("clientId", clientId);
    try {
      await actions[which](data);
    } catch (error) {
      if (error instanceof RedirectSignal) return decodeURIComponent(error.url.replace(/\+/g, " "));
      throw error;
    }
    throw new Error("action returned without redirecting");
  }

  it("are the owner's or an operator's: anyone else changes nothing", async () => {
    const client = await createClientRecord({ name: "Smoke TEST Co" }, actor);
    operator = false;
    expect(await press("archiveClientAction", client.id)).toContain("Owner or operator access is needed");
    expect(await statusOf(client.id)).not.toBe("archived");
    operator = true;
    expect(await press("archiveClientAction", client.id)).toBe(`/app/clients?archived=${client.id}`);
    expect(await statusOf(client.id)).toBe("archived");
    operator = false;
    expect(await press("restoreClientAction", client.id)).toContain("Owner or operator access is needed");
    expect(await statusOf(client.id)).toBe("archived");
  }, 30_000);

  it("a made-up client id changes nothing", async () => {
    const before = await count();
    expect(await press("archiveClientAction", "client-nobody")).toContain("no longer exists");
    expect(await count()).toBe(before);
  }, 30_000);
});
