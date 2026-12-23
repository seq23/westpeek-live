import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpeakerTeleprompterLive } from "@/components/speakers/SpeakerTeleprompterLive";

/** A long unbroken word (a URL, a hyphenated name) must wrap inside the card at 320-390 px, not push the page sideways. */
describe("teleprompter card wraps long words", () => {
  it("the card title and body carry break-words", () => {
    const initial = {
      approved: { id: "v1", versionNumber: 1, author: "producer", cards: [{ id: "c1", title: "https://example.com/a/very/long/unbroken/link/that/never/ends", body: "Supercalifragilisticexpialidocious".repeat(4) }], talkingPoints: [], script: "" },
      pendingVersionNumber: null,
      liveCue: null,
      stage: {},
    } as never;
    const html = renderToStaticMarkup(createElement(SpeakerTeleprompterLive, { eventId: "e1", initial }));
    const title = html.match(/<h2[^>]*data-testid="teleprompter-card-title"/)?.[0] || "";
    const body = html.match(/<p[^>]*data-testid="teleprompter-card-body"/)?.[0] || "";
    expect(title).toContain("break-words");
    expect(body).toContain("break-words");
  });
});
