import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Every event area has one layout, and it asks for the event before any page below can make one up
 * from the address. A mistyped venue link from a flyer is a 404; every real way of naming an event
 * still opens; a store that cannot be read is an error, never "no such event".
 */
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
// The chrome is not under test, and the real bar would drag React's server cache() into a node test.
vi.mock("@/components/command/EventChromeStack", () => ({ EventChromeStack: () => null }));
vi.mock("@/components/command/EventCommandBar", () => ({ EventCommandBar: () => null }));
vi.mock("@/components/system/SafeSection", () => ({ SafeSection: () => null }));
vi.mock("@/components/venue/VenueChrome", () => ({ VenueChrome: () => null }));
vi.mock("@/components/capacity/PlanUpgradeBanner", () => ({ PlanUpgradeBanner: () => null }));
vi.mock("@/components/events/EventWorkspaceSpine", () => ({ EventWorkspaceSpine: () => null }));

import AdminTestingLayout from "@/app/admin/testing/[eventId]/layout";
import AdminTestingNotFound from "@/app/admin/testing/not-found";
import AppEventLayout from "@/app/app/events/[eventId]/layout";
import AppNotFound from "@/app/app/events/not-found";
import ClientEventLayout from "@/app/client/[clientSlug]/events/[eventId]/layout";
import ClientNotFound from "@/app/client/[clientSlug]/events/not-found";
import CrewEventLayout from "@/app/crew/events/[eventId]/layout";
import CrewNotFound from "@/app/crew/events/not-found";
import SpeakerEventLayout from "@/app/speaker/events/[eventId]/layout";
import SpeakerNotFound from "@/app/speaker/events/not-found";
import SponsorEventLayout from "@/app/sponsor/events/[eventId]/layout";
import SponsorNotFound from "@/app/sponsor/events/not-found";
import VenueEventLayout from "@/app/venue/[eventId]/layout";
import BoothPage from "@/app/venue/[eventId]/expo/[boothId]/page";
import VenueNotFound from "@/app/venue/not-found";
import SessionRoomPage from "@/app/venue/[eventId]/sessions/[sessionId]/page";
import { createDbClient, type D1DatabaseLike } from "@/lib/d1/query";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";
import { createEventRecord, findEventRecord } from "@/services/events/eventRepository";
import { resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { D1RuntimeStore } from "@/services/runtime/d1RuntimeStore";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";

const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const layouts = {
  venue: VenueEventLayout,
  crew: CrewEventLayout,
  speaker: SpeakerEventLayout,
  sponsor: SponsorEventLayout,
  client: ClientEventLayout,
  producer: AppEventLayout,
  testing: AdminTestingLayout,
};
const areas = Object.keys(layouts) as (keyof typeof layouts)[];
const open = (area: keyof typeof layouts, eventId: string) =>
  (layouts[area] as (props: unknown) => Promise<unknown>)({ children: null, params: Promise.resolve({ eventId, clientSlug: "acme" }) });

/** The five demo events: by id, by the short address, by public code, and the Nova aliases. */
const SAMPLES = [
  "demo", "event-summit", "nova-summit", "nova-founder-summit",
  "leadership-reset-webinar", "event-webinar",
  "seed-demo-day", "event-demo-day",
  "provider-innovation-expo", "event-expo",
  "premium-workshop-intensive", "event-workshop",
];

/** The real D1 store over a database whose every statement fails the way D1 reports it. */
function brokenD1(message: string) {
  const db = { prepare: () => { throw new Error(message); }, batch: async () => { throw new Error(message); } } as unknown as D1DatabaseLike;
  return new D1RuntimeStore(createDbClient(db));
}

describe("links into an event area", () => {
  let tempDir: string;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-area-404-"));
    setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
    resetOverlayForTests();
  });
  afterEach(() => {
    setRuntimeStoreForTests(undefined);
    resetOverlayForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  for (const area of areas) {
    it(`${area}: a link that matches no event is a 404`, async () => {
      for (const typed of ["zzz-not-real", "constructor"]) await expect(open(area, typed)).rejects.toMatchObject(NOT_FOUND);
    });

    it(`${area}: the demo events and a created event still open`, async () => {
      for (const sample of SAMPLES) await expect(open(area, sample)).resolves.toBeTruthy();
      const event = await createEventRecord({ name: "Flyer Night", when: "now" }, owner);
      await expect(open(area, event.id)).resolves.toBeTruthy();
    });
  }

  it("the session and booth pages, which render beside the layout, give the same 404 and do not crash", async () => {
    const pages = (eventId: string) =>
      [SessionRoomPage, BoothPage].map((page) => (page as (props: unknown) => Promise<unknown>)({ params: Promise.resolve({ eventId, sessionId: "session-main", boothId: "booth-clarity" }) }));
    for (const unknown of pages("zzz-not-real")) await expect(unknown).rejects.toMatchObject(NOT_FOUND);
    for (const demo of pages("demo")) await expect(demo).resolves.toBeTruthy();
  });

  it("a join code, with or without its hyphen, still lands on its event", async () => {
    const event = (await findEventRecord((await createEventRecord({ name: "Flyer Night", when: "now" }, owner)).id))!;
    for (const typed of [event.joinCode, event.joinCode.replace("-", "").toUpperCase()]) {
      await expect(open("venue", typed)).rejects.toMatchObject({ digest: expect.stringContaining(`;/venue/${event.id};`) });
      // The client area reads the event for itself and never sent a code elsewhere.
      await expect(open("client", typed)).resolves.toBeTruthy();
    }
  });

  it("a database that cannot be read is an error, not a 404", async () => {
    setRuntimeStoreForTests(brokenD1("D1_ERROR: Network connection lost."));
    for (const area of areas) await expect(open(area, "spring-showcase")).rejects.toThrow("Network connection lost");
  });

  it("an events table that is not there is an error, not a 404, and demo events still open", async () => {
    setRuntimeStoreForTests(brokenD1("D1_ERROR: no such table: runtime_events"));
    for (const area of areas) {
      await expect(open(area, "spring-showcase")).rejects.toThrow("no such table");
      await expect(open(area, "demo")).resolves.toBeTruthy();
    }
  });

  it("each area answers with the not-found page and its door to the event code", () => {
    const venue = renderToStaticMarkup(createElement(VenueNotFound));
    expect(venue).toContain("This venue link does not match any event.");
    for (const page of [VenueNotFound, CrewNotFound, SpeakerNotFound, SponsorNotFound, ClientNotFound, AppNotFound, AdminTestingNotFound] as ComponentType[]) {
      const html = renderToStaticMarkup(createElement(page));
      expect(html).toContain("We can&#x27;t find that event");
      expect(html).toContain('href="/join"');
    }
  });
});
