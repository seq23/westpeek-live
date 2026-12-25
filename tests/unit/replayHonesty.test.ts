import { createElement, type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EventRoute from "@/app/events/[slug]/page";
import { ReplayCenter } from "@/components/venue/ReplayCenter";
import { VenueStateNotice } from "@/components/venue/VenueStateNotice";
import { buildVirtualVenueModel } from "@/services/venue/virtualVenueService";

// An ended event offers "Open replay" when a recording can be played, and says plainly when none can.
// Nothing records today, so the playable case is made here by giving the model one recording.

const recording = vi.hoisted(() => ({ posted: false }));
const PLAYABLE = { id: "replay-one", title: "Opening keynote", status: "available" as const, durationSeconds: 600, playbackUrl: "https://media.example/replay.mp4" };

vi.mock("@/services/venue/virtualVenueService", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/venue/virtualVenueService")>();
  return { ...real, buildVirtualVenueModel: (eventId: string) => {
    const model = real.buildVirtualVenueModel(eventId);
    return recording.posted ? { ...model, replays: [PLAYABLE] } : { ...model, replays: model.replays.map((replay) => ({ ...replay, status: "not_available" as const, playbackUrl: undefined })) };
  } };
});

/** A seeded event that has ended. */
const ENDED = "leadership-reset-webinar";

async function publicPage() {
  const element = await EventRoute({ params: Promise.resolve({ slug: ENDED }) });
  const stream = await renderToReadableStream(element as ReactNode);
  await stream.allReady;
  return new Response(stream).text();
}

const notice = () => renderToStaticMarkup(createElement(VenueStateNotice, { model: buildVirtualVenueModel(ENDED), gate: "ended", isHost: false }));
const center = () => {
  const model = buildVirtualVenueModel(ENDED);
  return renderToStaticMarkup(createElement(ReplayCenter, { eventId: model.eventId, replays: model.replays }));
};

describe("an ended event is honest about its replay", () => {
  beforeEach(() => { recording.posted = false; });

  it("with a recording, the public page and the venue notice open it", async () => {
    recording.posted = true;
    const html = await publicPage();
    expect(html).toContain("Open replay");
    expect(html).toContain("The replay is ready to watch.");
    expect(notice()).toContain('data-testid="venue-state-replay-link"');
    expect(center()).toContain("Pick a session to watch it again.");
    expect(center()).toContain(`href="${PLAYABLE.playbackUrl}"`);
  });

  it("with none, there is no replay button and the pages say so", async () => {
    const html = await publicPage();
    expect(html).not.toContain("Open replay");
    expect(notice()).not.toContain('data-testid="venue-state-replay-link"');
    expect(notice()).toContain("No replay is posted for this event");
    expect(center()).toContain("No replay is posted for this event. If one is added, it will be on this page.");
    expect(center()).not.toContain("Recordings appear here");
  });
});
