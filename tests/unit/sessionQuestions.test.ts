import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionRoomExperience } from "@/components/venue/SessionRoomExperience";

const model = { eventId: "evt-1" } as never;
const session = { id: "s1", title: "Breakout", description: "Small group.", speakerNames: [] } as never;
const html = renderToStaticMarkup(createElement(SessionRoomExperience, { model, session }));

describe("the session page says only what works", () => {
  it("sends a question to the Help page, where Talk to a person is", () => {
    expect(html).toContain('href="/venue/evt-1/help"');
    expect(html).toContain("Talk to a person");
  });

  it("says the live show is on the stage, with a link, and names no video provider", () => {
    expect(html).toContain('href="/venue/evt-1/stage"');
    expect(html).not.toMatch(/LiveKit|Cloudflare Stream|Daily|Provider:/);
  });

  it("claims no Q&A collection and no polls, which have nothing behind them", () => {
    expect(html).not.toMatch(/Polls|Questions are collected|Q&amp;A/);
  });
});
