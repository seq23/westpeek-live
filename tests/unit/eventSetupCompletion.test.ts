import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getSetupCompletion } from "@/services/events/eventSetupCompletionService";

describe("event setup completion", () => {
  it("contains all named v4 setup sections", () => {
    const completion = getSetupCompletion("event-summit");
    expect(completion.sections.map((section) => section.key)).toEqual(expect.arrayContaining(["branding", "attendee-flow", "venue", "agenda", "access", "communications", "preview"]));
  });

  it("every setup step links to a page that exists (the Video step used to answer 404)", () => {
    const completion = getSetupCompletion("event-summit");
    expect(completion.sections.length).toBeGreaterThan(10);
    for (const section of completion.sections) {
      const segment = section.href.replace("/app/events/event-summit/", "");
      const page = join(process.cwd(), "app", "app", "events", "[eventId]", segment, "page.tsx");
      expect(existsSync(page), `${section.key} links to ${section.href}, which has no page`).toBe(true);
    }
  });
});
