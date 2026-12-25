import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import AgendaRoute from "@/app/events/[slug]/agenda/page";
import EventRoute from "@/app/events/[slug]/page";
import RegisterRoute from "@/app/events/[slug]/register/page";
import SpeakersRoute from "@/app/events/[slug]/speakers/page";
import SponsorsRoute from "@/app/events/[slug]/sponsors/page";
import { createDbClient, type D1DatabaseLike } from "@/lib/d1/query";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";
import { archiveEventRecord, createEventRecord, findEventRecord, setEventStatus } from "@/services/events/eventRepository";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { D1RuntimeStore } from "@/services/runtime/d1RuntimeStore";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";

// A guest who mistypes a flyer link must be told the page is not there (404), and only then. A real
// event keeps its page, and a store that could not be read is an error, never "no such event".

const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
const routes = { event: EventRoute, agenda: AgendaRoute, register: RegisterRoute, speakers: SpeakersRoute, sponsors: SponsorsRoute };
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

async function open(route: keyof typeof routes, slug: string) {
  const element = await routes[route]({ params: Promise.resolve({ slug }) });
  // The pages hold parts that load late; wait for all of them, as the browser would.
  const stream = await renderToReadableStream(element as ReactNode);
  await stream.allReady;
  return new Response(stream).text();
}

/** The real D1 store over a database whose every statement fails the way D1 reports it. */
function brokenD1(message: string) {
  const db = { prepare: () => { throw new Error(message); }, batch: async () => { throw new Error(message); } } as unknown as D1DatabaseLike;
  return new D1RuntimeStore(createDbClient(db));
}

describe("public /events/[slug] links", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-event-404-"));
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
  });
  afterEach(() => {
    setRuntimeStoreForTests(undefined);
    resetOverlayForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  for (const route of Object.keys(routes) as (keyof typeof routes)[]) {
    it(`${route}: a link that matches no event is a 404`, async () => {
      await expect(open(route, "not-a-real-event")).rejects.toMatchObject(NOT_FOUND);
    });
  }

  it("words every JavaScript object answers to are a 404 too", async () => {
    for (const word of ["constructor", "__proto__"]) await expect(open("event", word)).rejects.toMatchObject(NOT_FOUND);
  });

  it("sample events and their short address still open", async () => {
    expect(await open("event", "demo")).toContain("sample event");
    expect(await open("event", "nova-summit")).toContain("sample event");
  });

  it("live, draft, ended and archived events keep their pages", async () => {
    const live = await createEventRecord({ name: "Spring Showcase", when: "now" }, owner);
    const draft = await createEventRecord({ name: "Quiet Draft", when: "later" }, owner);
    const ended = await createEventRecord({ name: "Winter Recap", when: "now" }, owner);
    await setEventStatus(ended.id, "ended", owner);
    const archived = await createEventRecord({ name: "Old Gala", when: "now" }, owner);
    await archiveEventRecord(archived.id, owner);

    for (const route of Object.keys(routes) as (keyof typeof routes)[]) {
      expect(await open(route, live.slug)).toContain("Spring Showcase");
    }
    expect(await open("event", draft.slug)).toContain("This event is not publicly open");
    expect(await open("event", archived.slug)).toContain("This event is not publicly open");
    // Nothing records yet, so an ended event says so instead of offering a button that opens nothing.
    const endedPage = await open("event", ended.slug);
    expect(endedPage).toContain("No replay is posted for it");
    expect(endedPage).not.toContain("Open replay");
  });

  it("a join code typed without its hyphen opens its event", async () => {
    const event = (await findEventRecord((await createEventRecord({ name: "Flyer Night", when: "now" }, owner)).id))!;
    const typed = event.joinCode.replace("-", "");
    expect(typed).not.toBe(event.joinCode);
    expect(await open("event", typed)).toContain("Flyer Night");
  });

  it("a database that cannot be read is an error, not a 404", async () => {
    setRuntimeStoreForTests(brokenD1("D1_ERROR: Network connection lost."));
    for (const route of Object.keys(routes) as (keyof typeof routes)[]) {
      await expect(open(route, "spring-showcase")).rejects.toThrow("Network connection lost");
    }
  });

  it("an events table that is not there is an error, not a 404, and sample events still open", async () => {
    setRuntimeStoreForTests(brokenD1("D1_ERROR: no such table: runtime_events"));
    await expect(open("event", "spring-showcase")).rejects.toThrow("no such table");
    expect(await open("event", "demo")).toContain("sample event");
  });
});
