import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A hand-off that can reach nobody must be seen by the crew. Sequoia is told by email only, Scooter by
 * email and phone alert; the team list in Settings holds the addresses and by default has none.
 */
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { ownerGaps, readOwnerGaps } from "@/services/miles/ownerReach";
import { OwnerReachWarning } from "@/components/miles/OwnerReachWarning";
import { AsksPanel } from "@/components/miles/AsksPanel";
import { PhoneAlertsPanel } from "@/components/miles/PhoneAlertsPanel";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { addPhone } from "@/services/miles/alerts";

const KEYS = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
const sequoia = (email: string) => ({ name: "Sequoia Taylor", email, role: "owner" });
const scooter = (email: string) => ({ name: "Scooter Hicks", email, role: "producer" });

/** Every element in a rendered tree, found without a browser. */
function walk(node: unknown, visit: (el: { type: unknown; props: Record<string, unknown> }) => void) {
  if (Array.isArray(node)) return node.forEach((child) => walk(child, visit));
  if (!node || typeof node !== "object") return;
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (el.props) {
    visit({ type: el.type, props: el.props });
    walk(el.props.children, visit);
  }
}
const testIds = (tree: unknown) => { const ids: string[] = []; walk(tree, (el) => { if (typeof el.props["data-testid"] === "string") ids.push(el.props["data-testid"] as string); }); return ids; };
const mentions = (tree: unknown, component: unknown) => { let found = false; walk(tree, (el) => { if (el.type === component) found = true; }); return found; };

let store: FileRuntimeStore;
beforeEach(() => {
  store = new FileRuntimeStore(join(mkdtempSync(join(tmpdir(), "reach-")), "runtime.json"));
  setRuntimeStoreForTests(store);
});
const settings = (members: { name: string; email: string; role: string }[]) => store.setAgencySettings({ id: "west-peek", agencyName: "West Peek", primaryColor: "#050505", accentColor: "#F05A1A", members, updatedBy: "t", updatedByLabel: "t", updatedAt: "2026-12-23T00:00:00.000Z" });

describe("who a hand-off cannot reach", () => {
  it("warns about Sequoia when the team list has her with no address (the shipped default)", () => {
    expect(ownerGaps([sequoia("")], 1).map((gap) => gap.owner)).toEqual(["sequoia"]);
  });
  it("warns about Sequoia when her address is not an address, or she is not on the list at all", () => {
    expect(ownerGaps([sequoia("not-an-address")], 1).map((gap) => gap.owner)).toContain("sequoia");
    expect(ownerGaps([], 1).map((gap) => gap.owner)).toContain("sequoia");
  });
  it("is quiet when she has an address, and when Scooter has a phone but no address", () => {
    expect(ownerGaps([sequoia("s@example.test"), scooter("")], 1)).toEqual([]);
  });
  it("warns about Scooter only when he has neither an address nor a phone with alerts on", () => {
    expect(ownerGaps([sequoia("s@example.test"), scooter("")], 0).map((gap) => gap.owner)).toEqual(["scooter"]);
    expect(ownerGaps([sequoia("s@example.test"), scooter("c@example.test")], 0)).toEqual([]);
  });
  it("does not judge Scooter on a phone list that could not be read", () => {
    expect(ownerGaps([sequoia("s@example.test"), scooter("")], undefined)).toEqual([]);
  });
});

describe("what the crew sees", () => {
  it("shows the warning with default settings, and clears it once Sequoia has an address", async () => {
    expect(testIds(await OwnerReachWarning())).toContain("owner-no-channel");
    const gaps = (tree: unknown) => { const owners: unknown[] = []; walk(tree, (el) => { if (el.props["data-testid"] === "owner-no-channel") owners.push(el.props["data-owner"]); }); return owners; };
    expect(gaps(await OwnerReachWarning())).toEqual(["sequoia", "scooter"]);
    await settings([sequoia("s@example.test"), scooter("c@example.test")]);
    expect(await OwnerReachWarning()).toBeNull();
  });
  it("shows Scooter's warning once no phone is on, and clears it when one is turned on", async () => {
    await settings([sequoia("s@example.test"), scooter("")]);
    expect(testIds(await OwnerReachWarning())).toContain("owner-no-channel");
    const added = await addPhone({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", ...KEYS, label: "Scooter's phone", addedBy: "Scooter" });
    expect(added.ok).toBe(true);
    expect(await OwnerReachWarning()).toBeNull();
  });
  it("says it could not check when the store fails, never that all is fine", async () => {
    setRuntimeStoreForTests({ getAgencySettings: async () => { throw new Error("down"); }, listMilesPhones: async () => { throw new Error("down"); } } as never);
    expect(await readOwnerGaps()).toBeUndefined();
    expect(testIds(await OwnerReachWarning())).toContain("owner-reach-unreadable");
  });
  it("is on the event Inbox for the workspace and in Settings, and not on the crew page", async () => {
    await ensureRuntimeEvent("reach-event").catch(() => undefined);
    expect(mentions(await AsksPanel({ eventId: "reach-event", view: "workspace" }), OwnerReachWarning)).toBe(true);
    expect(mentions(await AsksPanel({ eventId: "reach-event", view: "crew" }), OwnerReachWarning)).toBe(false);
    expect(mentions(await PhoneAlertsPanel(), OwnerReachWarning)).toBe(true);
  });
});
