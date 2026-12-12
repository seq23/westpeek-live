import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * R-EVT-02 (privacy counsel, 12 Dec 2026): before anyone registers, the form says the event may be recorded,
 * where clips may appear and how not to be in them. Legal safety text, so pinned word for word. A virtual venue
 * has no check-in desk, so the way out is staying off camera and off stage, which registration alone never puts you on.
 */
const source = readFileSync(new URL("../../components/venue/PublicEventPage.tsx", import.meta.url), "utf8");
const NOTICE = "This event may be recorded, and clips may appear on the host&rsquo;s and its sponsors&rsquo; channels. Watching and chat never put you on camera. If you&rsquo;d rather not appear, stay off camera and off stage.";

describe("the registration form carries the recording notice", () => {
  it("says it word for word, above the submit button", () => {
    expect(source).toContain(NOTICE);
    expect(source.indexOf(NOTICE)).toBeLessThan(source.indexOf("Submit registration"));
  });
});
