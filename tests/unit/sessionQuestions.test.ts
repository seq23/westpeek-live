import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SessionRoomExperience } from "@/components/venue/SessionRoomExperience";

vi.mock("@/components/venue/LiveKitVideoSurface", () => ({ LiveKitVideoSurface: () => null }));

const model = { eventId: "evt-1" } as never;
const session = { id: "s1", title: "Breakout", description: "Small group.", speakerNames: [] } as never;
const html = renderToStaticMarkup(createElement(SessionRoomExperience, { model, session }));

describe("the session page says only what works", () => {
  it("sends a question to the Help page, where Talk to a person is", () => {
    expect(html).toContain('href="/venue/evt-1/help"');
    expect(html).toContain("Talk to a person");
  });

  it("claims no Q&A collection and no polls, which have nothing behind them", () => {
    expect(html).not.toMatch(/Polls|Questions are collected|Q&amp;A/);
  });
});
