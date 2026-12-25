import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CameraPreview } from "@/components/venue/SpeedNetworkingLive";
import { LiveKitRoomShell } from "@/components/video/LiveKitRoomShell";

// When the camera or the video server is missing, the page says so in plain words and stays up.

// There is no DOM here, so the two hooks the preview uses are played by hand: state is kept between
// calls of the component, and the effect runs when the test says so.
const hooks = vi.hoisted(() => ({ byHand: false, state: undefined as unknown, effects: [] as Array<() => unknown> }));
const video = vi.hoisted(() => ({ join: async (): Promise<unknown> => ({}) }));

vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  return {
    ...real,
    useState: (first: unknown) => hooks.byHand
      ? [hooks.state === undefined ? first : hooks.state, (next: unknown) => { hooks.state = next; }]
      : real.useState(first),
    useEffect: (effect: () => undefined, deps?: unknown[]) => hooks.byHand ? void hooks.effects.push(effect) : real.useEffect(effect, deps),
    useRef: (first: unknown) => hooks.byHand ? { current: first } : real.useRef(first),
  };
});

vi.mock("@/services/video/livekitRoomUiService", () => ({ buildResilientVideoJoinResult: () => video.join() }));

afterEach(() => {
  hooks.byHand = false;
  hooks.state = undefined;
  hooks.effects = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("speed networking camera preview", () => {
  it("says the camera is not available when the browser has no camera support at all", () => {
    vi.stubGlobal("navigator", {});
    hooks.byHand = true;
    CameraPreview({ testId: "preview" });
    hooks.effects.forEach((effect) => effect());
    const after = CameraPreview({ testId: "preview" }) as ReactElement;
    hooks.byHand = false;
    const markup = renderToStaticMarkup(after);
    expect(markup).toContain('data-preview-state="denied"');
    expect(markup).toContain("Your camera is not available on this device. The match still works with audio.");
  });
});

async function room() {
  const element = await LiveKitRoomShell({ eventId: "event-summit", roomId: "main-stage", roomType: "main_stage", role: "attendee", title: "Main stage", description: "The room." });
  return renderToStaticMarkup(createElement("div", null, element as ReactNode));
}

describe("a video room that cannot open", () => {
  it("never prints the provider's own error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    video.join = async () => { throw new Error("invalid API key: LIVEKIT_API_KEY is not set"); };
    const markup = await room();
    expect(markup).toContain("The video room could not start. Reload this page to try again.");
    expect(markup).not.toContain("LIVEKIT_API_KEY");
  });

  it("says no video connection is set up when the server has none", async () => {
    video.join = async () => ({ room: { provider: "livekit" }, livekitUrl: undefined, token: { token: "" } });
    expect(await room()).toContain("No video connection is set up on this server, so no room can open here.");
  });
});
