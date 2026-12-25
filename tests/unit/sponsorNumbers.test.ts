import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ status: "ended", readFails: false, profilesFail: false }));

const snapshot = {
  sponsorLeadOptIns: [
    { id: "1", eventId: "evt-1", sponsorBoothId: "acme", attendeeId: "a", allowedFields: ["name"], createdAt: "2026-01-01T00:00:00Z" },
    // The same person twice counts once.
    { id: "2", eventId: "evt-1", sponsorBoothId: "acme", attendeeId: "a", allowedFields: ["name"], createdAt: "2026-01-01T00:01:00Z" },
    { id: "3", eventId: "evt-1", sponsorBoothId: "acme", attendeeId: "b", allowedFields: ["name"], createdAt: "2026-01-01T00:02:00Z" },
    // Hidden, another booth, another event: none of these are Acme's to count.
    { id: "4", eventId: "evt-1", sponsorBoothId: "acme", attendeeId: "hidden", allowedFields: [], createdAt: "2026-01-01T00:03:00Z" },
    { id: "5", eventId: "evt-1", sponsorBoothId: "other", attendeeId: "c", allowedFields: [], createdAt: "2026-01-01T00:04:00Z" },
    { id: "6", eventId: "evt-2", sponsorBoothId: "acme", attendeeId: "d", allowedFields: [], createdAt: "2026-01-01T00:05:00Z" },
  ],
  analyticsEvents: [
    { eventId: "evt-1", kind: "attendee_visited_sponsor_booth", subjectId: "acme" },
    { eventId: "evt-1", kind: "attendee_visited_sponsor_booth", subjectId: "acme" },
    { eventId: "evt-1", kind: "attendee_visited_sponsor_booth", subjectId: "acme" },
    // The opt-in's own record names the attendee, not the booth: not a second page open.
    { eventId: "evt-1", kind: "attendee_visited_sponsor_booth", subjectId: "a" },
    { eventId: "evt-1", kind: "attendee_visited_sponsor_booth", subjectId: "other" },
    { eventId: "evt-2", kind: "attendee_visited_sponsor_booth", subjectId: "acme" },
    { eventId: "evt-1", kind: "attendee_joined_lobby", subjectId: "acme" },
  ],
  auditLogs: [] as Array<{ eventId: string; action: string }>,
};

vi.mock("@/services/runtime/runtimeStoreFactory", () => ({
  getRuntimeStore: () => ({
    listAttendeeProfiles: async () => {
      if (state.profilesFail) throw new Error("store down");
      return [{ attendeeId: "hidden", hiddenFromDirectory: true }];
    },
    readSnapshot: async () => {
      if (state.readFails) throw new Error("store down");
      return snapshot;
    },
  }),
}));
vi.mock("@/services/events/eventRepository", () => ({ findEventRecord: async () => ({ id: "evt-1", name: "Test event", status: state.status }) }));
vi.mock("@/services/guests/guestStateService", () => ({ getSponsorBooth: async () => undefined }));
vi.mock("@/lib/actions/guestActions", () => ({ saveSponsorBoothAction: async () => undefined }));
vi.mock("@/components/guests/GuestIdentityForm", () => ({ GuestIdentityForm: () => null }));
vi.mock("@/components/guests/ViewAsBanner", () => ({ ViewAsBanner: () => null }));
vi.mock("@/components/miles/MilesConciergeSection", () => ({ MilesConciergeSection: () => null }));
vi.mock("@/components/shared/LocalTime", () => ({ LocalTime: () => null }));

async function page(surface: "report" | "leads") {
  const { SponsorPortalLive } = await import("@/components/sponsors/SponsorPortalLive");
  const element = await SponsorPortalLive({ eventId: "evt-1", surface, sponsor: { guestId: "acme", name: "Ada", company: "Acme" } as never });
  return renderToStaticMarkup(element);
}

beforeEach(() => {
  state.status = "ended";
  state.readFails = false;
  state.profilesFail = false;
  snapshot.auditLogs = [];
});

describe("a sponsor's own numbers after the show", () => {
  it("counts their booth only, leaves out a hidden person, counts a person once", async () => {
    const html = await page("report");
    expect(html).toContain("2 people shared their details at your booth.");
    expect(html).toContain("Your booth page was opened 3 times.");
    expect(html).not.toContain("could not be saved");
  });

  it("says when some actions were not saved, so a low number is not read as the truth", async () => {
    snapshot.auditLogs = [{ eventId: "evt-1", action: "analytics_save_failed" }, { eventId: "evt-2", action: "analytics_save_failed" }];
    const { unsavedNote } = await import("@/services/reports/eventReport");
    expect(await page("report")).toContain(unsavedNote(1));
  });

  it("shows no numbers before the event has ended", async () => {
    state.status = "live";
    const html = await page("report");
    expect(html).toContain("The event has not ended yet");
    expect(html).not.toContain("shared their details at your booth.</li>");
  });

  it("says no leads yet only when it read the store and found none", async () => {
    const saved = snapshot.sponsorLeadOptIns;
    snapshot.sponsorLeadOptIns = [];
    try {
      expect(await page("leads")).toContain("No leads yet. They appear here when an attendee chooses to share their details at your booth. Name your booth first so it is in the Expo.");
    } finally {
      snapshot.sponsorLeadOptIns = saved;
    }
  });

  it("says it could not read, and never a zero, when the store is down", async () => {
    state.readFails = true;
    for (const surface of ["report", "leads"] as const) {
      const html = await page(surface);
      expect(html).toContain("We couldn’t read your");
      expect(html).not.toMatch(/\d (people|person|attendee)/);
      expect(html).not.toContain("No leads yet");
    }
  });

  it("lists and counts nobody when it cannot tell who hid themselves", async () => {
    state.profilesFail = true;
    for (const surface of ["report", "leads"] as const) {
      const html = await page(surface);
      expect(html).toContain("We couldn’t read your");
      expect(html).not.toContain("Attendee a");
      expect(html).not.toContain("No leads yet");
    }
  });
});
