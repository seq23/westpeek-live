import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { createEventRecord, findEventRecord, setEventStatus } from "@/services/events/eventRepository";
import { draftEventForRequest } from "@/services/events/requestEventFollowUp";
import { planFitHealth, scheduledEventsTooBigForPlan } from "@/services/capacity/livekitPlanFitService";
import { PlanUpgradeBanner } from "@/components/capacity/PlanUpgradeBanner";
import { GET as health } from "@/app/api/runtime/health/route";
import {
  approveEventRequest,
  bringRequestBack,
  confirmEventRequestByToken,
  declineEventRequest,
  getEventRequest,
  markRequestAsSpam,
  recordSettlement,
  submitEventRequest,
} from "@/services/event-intake/eventRequestPipeline";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";

/**
 * The red upgrade bar (owner, 24 Dec 2026: "what does that red bar mean?"). A request from the public
 * form drafts an event at once; nobody has said yes to it, so it must not tell anyone to buy a plan.
 * An approved, confirmed or paid request still does, and so does any event a producer made by hand.
 */
const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };

async function requestWithDraft() {
  const submitted = await submitEventRequest({ name: "Ada Lovelace", email: "ada@realco.io", company: "Realco", eventType: "Summit", audienceSize: "400", budgetRange: "25k_50k" });
  if (!submitted.ok) throw new Error(submitted.reason);
  // The same call the public form makes: it creates the draft and links it to the request.
  const eventId = await draftEventForRequest(submitted.request);
  if (!eventId) throw new Error("no draft event");
  return { id: submitted.request.id, eventId };
}

const warned = async () => (await scheduledEventsTooBigForPlan()).warnings.map((warning) => warning.event.id);
const barText = async () => renderToStaticMarkup(await PlanUpgradeBanner()).replace(/<[^>]+>/g, "");

async function approve(id: string) {
  const result = await approveEventRequest({ id, priceAmountCents: 450000, scopeSummary: "Full production for one day, two rehearsals, and the replay cut afterwards.", approvedBy: "owner" });
  if (!result.ok) throw new Error(result.reason);
  return result.request;
}

async function decline(id: string) {
  const result = await declineEventRequest({ id, reason: "We are not free that week.", declinedBy: "owner" });
  if (!result.ok) throw new Error(result.reason);
}

describe("the plan bar and event requests", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-planbar-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setRuntimeStoreForTests(undefined);
    resetOverlayForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("a request waiting for approval: no bar, a clean health answer, and the draft is left as it was", async () => {
    const { eventId } = await requestWithDraft();
    expect((await findEventRecord(eventId))?.status).toBe("draft");
    expect(await warned()).toEqual([]);
    expect(await barText()).toBe("");
    expect((await planFitHealth()).ok).toBe(true);
    expect((await (await health()).json()).planFit).toMatchObject({ ok: true, eventsNeedingUpgrade: 0, notice: "" });
    expect((await findEventRecord(eventId))?.status).toBe("draft");
  });

  it("approved, confirmed and paid requests each raise the bar", async () => {
    const { id, eventId } = await requestWithDraft();
    const approved = await approve(id);
    expect(await warned()).toEqual([eventId]);
    expect(await barText()).toContain("Upgrade before");

    await confirmEventRequestByToken(approved.confirmToken as string);
    expect((await getEventRequest(id))?.state).toBe("confirmed");
    expect(await warned()).toEqual([eventId]);

    await recordSettlement({ id, method: "manual", settledBy: "owner" });
    expect((await getEventRequest(id))?.state).toBe("paid");
    expect(await warned()).toEqual([eventId]);
  });

  it("declining takes the bar down again, even after an approval", async () => {
    const { id, eventId } = await requestWithDraft();
    await approve(id);
    expect(await warned()).toEqual([eventId]);
    await decline(id);
    expect(await warned()).toEqual([]);
    expect((await findEventRecord(eventId))?.status).toBe("draft");
  });

  it("spam raises no bar; brought back it still waits, and approving it raises the bar", async () => {
    const { id, eventId } = await requestWithDraft();
    expect((await markRequestAsSpam(id)).ok).toBe(true);
    expect(await warned()).toEqual([]);
    expect((await bringRequestBack(id)).ok).toBe(true);
    expect(await warned()).toEqual([]);
    await approve(id);
    expect(await warned()).toEqual([eventId]);
  });

  it("an event a producer made by hand raises the bar, and so does a request's draft once a producer schedules it", async () => {
    const { eventId } = await requestWithDraft();
    const byHand = await createEventRecord({ name: "Realco Summit", when: "later" }, owner);
    expect(await warned()).toEqual([byHand.id]);
    await setEventStatus(eventId, "published", owner);
    expect((await warned()).sort()).toEqual([byHand.id, eventId].sort());
  });

  it("when the requests cannot be read, the warning stays", async () => {
    const { eventId } = await requestWithDraft();
    vi.spyOn(getRuntimeStore(), "listEventRequests").mockRejectedValue(new Error("database is down"));
    expect(await warned()).toEqual([eventId]);
    expect((await planFitHealth()).ok).toBe(false);
  });
});
