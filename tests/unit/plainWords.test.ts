import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { getRuntimeStore, setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { ensureRuntimeEvent, resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { createEventRecord, updateEventRecord } from "@/services/events/eventRepository";
import { getEventShow, showTimezone } from "@/services/run-of-show/eventShow";
import { pressShowClock } from "@/services/run-of-show/showClockService";
import { YourSlot } from "@/components/speakers/SpeakerPortalHome";
import { BrandedSetupError } from "@/components/system/BrandedSetupError";
import { formatEventDate } from "@/lib/utils/format";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";

const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
const text = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");

describe("the speaker card shows when a part really started", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-slot-"));
    process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
  });
  afterEach(() => { vi.useRealTimers(); setRuntimeStoreForTests(undefined); resetOverlayForTests(); fs.rmSync(tempDir, { recursive: true, force: true }); });

  it("the planned time before it starts, the real time once it has", async () => {
    const eventId = (await createEventRecord({ name: "Slot Summit", when: "now" }, owner)).id;
    const event = (await ensureRuntimeEvent(eventId))!;
    const now = new Date().toISOString();
    await getRuntimeStore().upsertSpecialGuestProfile({ guestId: "speaker-amara", eventId, role: "speaker", name: "Dr. Amara Okafor", company: "Nova", title: "Partner", createdAt: now, updatedAt: now });
    const [first, ...rest] = event.sessions;
    await updateEventRecord(eventId, { sessions: [{ ...first, speakerIds: ["speaker-amara"] }, ...rest] }, owner);
    await ensureRuntimeEvent(eventId);

    const card = async () => text(renderToStaticMarkup(await YourSlot({ eventId, speakerId: "speaker-amara" })));
    const segment = (await getEventShow(eventId)).segments.find((run) => run.segment.speakerIds.includes("speaker-amara"))!.segment;
    const planned = formatEventDate(segment.startAt, showTimezone(eventId));
    const startedAt = new Date(Date.parse(segment.startAt) + 7 * 60_000);
    const real = formatEventDate(startedAt.toISOString(), showTimezone(eventId));
    expect(real).not.toBe(planned);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.parse(segment.startAt) - 60_000));
    expect(await card()).toContain(`You're on at ${planned}`);

    vi.setSystemTime(startedAt);
    expect((await pressShowClock({ eventId, segmentId: segment.id, action: "start", key: "press-key-slot-1", actorRole: "producer" })).ok).toBe(true);
    expect(await card()).toContain(`You're on now (since ${real})`);

    vi.setSystemTime(new Date(startedAt.getTime() + 60_000));
    expect((await pressShowClock({ eventId, segmentId: segment.id, action: "advance", key: "press-key-slot-2", actorRole: "producer" })).ok).toBe(true);
    expect(await card()).toContain(`You were on at ${real}`);
  });
});

describe("a missing server setting", () => {
  it("says it in plain words; the setting names are folded away for whoever runs the site", () => {
    const html = renderToStaticMarkup(createElement(BrandedSetupError, { title: "Crew access is not configured yet.", message: "Crew login needs explicit access variables.", missingVariables: ["CREW_ACCESS_PASSWORD"], defaultValues: ["CREW_ACCESS_PASSWORD=<private value, 12+ characters>"] }));
    const [shown, folded] = html.split("<details");
    expect(text(shown)).toContain("This page is not ready yet");
    expect(text(shown)).toContain("Please tell your producer.");
    expect(text(shown)).not.toMatch(/variable|CREW_|cookie|configured/i);
    expect(folded).toContain("CREW_ACCESS_PASSWORD");
    expect(folded).not.toContain("<details open");
  });
});
