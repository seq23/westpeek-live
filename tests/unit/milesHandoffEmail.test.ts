import { beforeEach, describe, expect, it, vi } from "vitest";
import { notifyOwner } from "@/services/miles/notifyOwner";

const h = vi.hoisted(() => ({
  waiting: [] as Promise<unknown>[],
  marked: [] as unknown[],
  members: [] as Array<{ name: string; email: string }>,
  send: async () => ({ result: { status: "sent" }, log: { id: "l1" } }),
}));

vi.mock("@/services/miles/alerts", () => ({
  afterResponse: (_label: string, work: () => Promise<unknown>) => h.waiting.push(work().catch(() => undefined)),
  sendAlert: async () => undefined,
}));
vi.mock("@/services/agencies/agencySettingsService", () => ({ getAgencySettings: async () => ({ members: h.members }) }));
vi.mock("@/services/miles/ownerReach", () => ({ memberFor: () => h.members[0] }));
vi.mock("@/services/email/productionEmailService", () => ({ buildProductionEmailRequest: () => ({}), sendProductionEmail: () => h.send() }));
vi.mock("@/services/runtime/runtimeStoreFactory", () => ({
  getRuntimeStore: () => ({ appendEmailSendLog: async () => undefined, markSupportRequestEmailNotSent: async (input: unknown) => { h.marked.push(input); } }),
}));

const ticket = { id: "t1", eventId: "e1", subject: "ask", status: "open", createdAt: "2026-12-24T00:00:00Z", owner: "sequoia", askerRole: "sponsor" } as never;
const event = { name: "Demo", timezone: "America/Chicago" } as never;

async function run() {
  notifyOwner(ticket, event);
  await Promise.all(h.waiting);
}

describe("an ask whose owner could not be emailed says so", () => {
  beforeEach(() => {
    h.waiting = [];
    h.marked = [];
    h.members = [{ name: "Sequoia", email: "test@example.com" }];
    h.send = async () => ({ result: { status: "sent" }, log: { id: "l1" } });
  });

  it("leaves no mark when the email went", async () => {
    await run();
    expect(h.marked).toEqual([]);
  });

  it.each([["failed"], ["blocked"]])("marks the ask when the send %s", async (status) => {
    h.send = async () => ({ result: { status }, log: { id: "l1" } });
    await run();
    expect(h.marked).toEqual([{ id: "t1", eventId: "e1" }]);
  });

  it("marks it when no address is on the team list", async () => {
    h.members = [];
    await run();
    expect(h.marked).toHaveLength(1);
  });

  it("marks it when the send throws", async () => {
    h.send = async () => { throw new Error("outage"); };
    await run();
    expect(h.marked).toHaveLength(1);
  });
});
