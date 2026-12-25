import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A guest form pressed by a browser with no guest code for this event (the owner looking at a
 * speaker or sponsor page with the master key) writes nothing and says so on the page it came from.
 * It used to throw, which production showed as a blank "This page couldn't load" (25 Dec 2026).
 */
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => { throw new Error("nothing may be set"); } }) }));
vi.mock("next/navigation", () => ({ redirect: (target: string) => { throw new Error(`REDIRECT:${target}`); } }));

import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import {
  goOnStageAction,
  recordSpeakerTechCheckAction,
  registerGuestIdentityAction,
  saveSponsorBoothAction,
  submitSpeakerCueDeckAction,
} from "@/lib/actions/guestActions";

const cases: Array<[string, (form: FormData) => Promise<unknown>, string, string]> = [
  ["name form", registerGuestIdentityAction, "speaker", "/speaker/events/event-summit/backstage"],
  ["tech check", recordSpeakerTechCheckAction, "speaker", "/speaker/events/event-summit/tech-check"],
  ["go on stage", goOnStageAction, "speaker", "/speaker/events/event-summit/green-room"],
  ["cue cards", submitSpeakerCueDeckAction, "speaker", "/speaker/events/event-summit/teleprompter"],
  ["sponsor booth", saveSponsorBoothAction, "sponsor", "/sponsor/events/event-summit/booth"],
];

describe("a guest form with no guest code for the event", () => {
  let tempDir: string;
  let file: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-guest-refusal-"));
    file = path.join(tempDir, "runtime.json");
    setRuntimeStoreForTests(new FileRuntimeStore(file));
  });
  afterEach(() => { setRuntimeStoreForTests(undefined); fs.rmSync(tempDir, { recursive: true, force: true }); });

  it.each(cases)("%s: returns to its page with a sentence and writes nothing", async (_label, action, role, page) => {
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    const form = new FormData();
    form.set("eventId", "event-summit");
    form.set("role", role);
    form.set("returnTo", page);
    form.set("name", "Test Person");
    const thrown = await action(form).then(() => "no redirect", (error: Error) => error.message);
    expect(thrown.startsWith(`REDIRECT:${page}?error=`)).toBe(true);
    expect(decodeURIComponent(thrown.split("?error=")[1])).toBe(`Nothing was saved. This browser has no ${role} code for this event. Open your ${role} link, enter the code, then try again.`);
    expect(fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "").toBe(before);
  });
});
