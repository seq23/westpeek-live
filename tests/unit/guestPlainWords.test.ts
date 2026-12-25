import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { guestVideoMessage } from "@/services/video/guestVideoMessage";
import { LiveKitRoomClient } from "@/components/video/LiveKitRoomClient";
import { LiveKitVideoSurface } from "@/components/venue/LiveKitVideoSurface";
import { SpeakerCuePastePanel } from "@/components/speakers/SpeakerCuePastePanel";

vi.mock("@/lib/actions/guestActions", () => ({ submitSpeakerCueDeckAction: async () => {} }));

const PLUMBING = /LiveKit|Cloudflare|Daily|Google Meet|Ingress|Provider|token|not wired/;
const text = (html: string) => html.replace(/<[^>]+>/g, " ");

describe("guest screens say nothing about our plumbing", () => {
  it("a session page says there is no video here and points at the stage", () => {
    const html = renderToStaticMarkup(createElement(LiveKitVideoSurface, { stageHref: "/venue/evt-1/stage" }));
    expect(text(html)).toContain("No video on this page. The live show plays on the stage.");
    expect(html).toContain('href="/venue/evt-1/stage"');
    expect(text(html)).not.toMatch(PLUMBING);
  });

  it("a sponsor booth says it has no video, with no link", () => {
    const html = renderToStaticMarkup(createElement(LiveKitVideoSurface, {}));
    expect(text(html)).toContain("This booth has no video.");
    expect(html).not.toContain("<a ");
    expect(text(html)).not.toMatch(PLUMBING);
  });

  it("the room ready card asks the guest to join video", () => {
    const html = renderToStaticMarkup(createElement(LiveKitRoomClient, { serverUrl: "wss://example.invalid", token: "t", canPublishAudio: true, canPublishVideo: true, canShareScreen: false }));
    expect(text(html)).toContain("Join video");
    expect(text(html)).not.toMatch(PLUMBING);
  });

  it("the speaker paste panel says where to send a file, and never that upload is missing", () => {
    const html = renderToStaticMarkup(createElement(SpeakerCuePastePanel, { eventId: "evt-1", deck: { approved: [] } as never, submitted: false, readOnly: false }));
    expect(text(html)).toContain("add it under Your files in your green room");
    expect(text(html)).not.toMatch(PLUMBING);
  });

  it("the backup stage an attendee lands on names no provider and shows no server error", () => {
    const source = readFileSync("components/video/DailyFallbackStagePlayer.tsx", "utf8");
    expect(source).toContain('title="Backup stage"');
    expect(source).toContain("Reload this page in a minute to try again.");
    expect(source).not.toMatch(/Daily backup|attendee-safe|\{error\}/);
  });

  it("turns a provider fault into one plain line, and keeps the server's own refusals", () => {
    const plain = guestVideoMessage({ providerFailure: true, error: "Video provider not registered: livekit" }, "fallback");
    expect(plain).toBe("Video is not available right now. Try again in a moment.");
    expect(guestVideoMessage({ error: "Register for this event to join this room." }, "fallback")).toBe("Register for this event to join this room.");
    expect(guestVideoMessage({}, "fallback")).toBe("fallback");
  });

  it("both guest video panels use that plain line, and the stage never names its provider while connecting", () => {
    for (const file of ["components/video/GuestRoomVideo.tsx", "components/venue/BreakoutVideoJoinPanel.tsx"]) {
      expect(readFileSync(file, "utf8"), file).toContain("guestVideoMessage(json,");
    }
    expect(readFileSync("components/video/LiveKitIngressStagePlayer.tsx", "utf8")).not.toContain("Ingress feed");
  });
});
