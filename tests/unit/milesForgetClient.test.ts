import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetClientAction } from "@/lib/actions/milesMemoryActions";
import { forgetClient } from "@/services/miles/clientMemory";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";

const signedIn = { actor: null as { kind: string; id: string } | null };
vi.mock("@/lib/auth/workspaceActor", () => ({ getWorkspaceActor: async () => signedIn.actor }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(to); } }));

const OWNER = { kind: "owner", id: "owner" };
const note = (id: string, clientId: string) => ({ id, clientId, eventId: "evt-1", eventName: "Spring", asked: "a lapel mic", createdAt: "2026-12-01T10:00:00.000Z" });

describe("deleting what Miles remembers about one client", () => {
  let tempDir: string;
  let store: FileRuntimeStore;
  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-forget-"));
    store = new FileRuntimeStore(path.join(tempDir, "runtime.json"));
    setRuntimeStoreForTests(store);
    await store.appendMilesClientMemory(note("a-1", "client-acme"));
    await store.appendMilesClientMemory(note("a-2", "client-acme"));
    await store.appendMilesClientMemory(note("b-1", "client-bolt"));
  });
  afterEach(() => { vi.restoreAllMocks(); setRuntimeStoreForTests(undefined); fs.rmSync(tempDir, { recursive: true, force: true }); });

  const left = async () => [(await store.listMilesClientMemory("client-acme", 10)).length, (await store.listMilesClientMemory("client-bolt", 10)).length];

  it("the owner deletes that client's notes and nobody else's, and it is on the record", async () => {
    expect(await forgetClient("client-acme", OWNER)).toEqual({ status: "forgotten", count: 2 });
    expect(await left()).toEqual([0, 1]);
    const record = (JSON.parse(fs.readFileSync(path.join(tempDir, "runtime.json"), "utf8")).auditLogs as Array<{ action: string; resourceId: string }>).find((log) => log.action === "miles_memory_deleted");
    expect(record?.resourceId).toBe("client-acme");
    expect(JSON.stringify(record)).not.toContain("lapel");
  });

  it("anybody who is not the owner is refused and nothing goes", async () => {
    for (const actor of [null, { kind: "operator", id: "operator" }, { kind: "user", id: "u1" }]) {
      expect(await forgetClient("client-acme", actor)).toEqual({ status: "refused" });
    }
    expect(await left()).toEqual([2, 1]);
  });

  it("a made up, empty or wildcard client id deletes nothing", async () => {
    for (const id of ["", "client-nobody", "%", "client-acme' OR '1'='1"]) expect(await forgetClient(id, OWNER)).toEqual({ status: "nothing" });
    expect(await left()).toEqual([2, 1]);
  });

  it("the button asks the server who is signed in, never the form", async () => {
    const form = new FormData();
    form.set("clientId", "client-acme");
    form.set("actor", "owner");
    signedIn.actor = { kind: "operator", id: "operator" };
    await expect(forgetClientAction(form)).rejects.toThrow("/app/owner/miles-memory?result=refused");
    expect(await left()).toEqual([2, 1]);
    signedIn.actor = OWNER;
    await expect(forgetClientAction(form)).rejects.toThrow("/app/owner/miles-memory?result=forgotten");
    expect(await left()).toEqual([0, 1]);
  });

  it("when the notes cannot be read, nothing is deleted", async () => {
    const read = vi.spyOn(store, "listMilesClientMemory").mockRejectedValue(new Error("d1 is down"));
    const remove = vi.spyOn(store, "deleteMilesClientMemory");
    expect(await forgetClient("client-acme", OWNER)).toEqual({ status: "unavailable" });
    expect(remove).not.toHaveBeenCalled();
    read.mockRestore();
    expect(await left()).toEqual([2, 1]);
  });
});
