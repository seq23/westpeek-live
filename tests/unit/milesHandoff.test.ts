import { describe, expect, it } from "vitest";
import { ownerFor, replyByFor, replyByLabel } from "@/services/miles/handoff";
import { saysMoney } from "@/services/miles/moneyGuard";

/** The panel's hand-off table and the "by when" a person is told. */
const ROOM = { clientSlug: "west-peek" };
const CLIENT = { clientSlug: "acme" };
const NY = "America/New_York";
const event = (startAt: string, endAt: string) => ({ clientSlug: "west-peek", startAt, endAt, timezone: NY, status: "published" as const });

describe("who gets it", () => {
  it.each([
    ["sponsor", "question", ROOM, "sequoia"],
    ["sponsor", "question", CLIENT, "scooter"],
    ["client", "question", CLIENT, "scooter"],
    ["client", "question", ROOM, "scooter"],
    ["sponsor", "broken", ROOM, "scooter"],
    ["client", "broken", CLIENT, "scooter"],
    ["attendee", "question", ROOM, "host"],
    ["vip", "broken", ROOM, "host"],
    ["visitor", "broken", CLIENT, "host"],
    ["attendee", "legal", ROOM, "sequoia"],
    ["client", "legal", CLIENT, "sequoia"],
  ] as const)("a %s with a %s ask", (role, topic, on, owner) => {
    expect(ownerFor(role, topic, on)).toBe(owner);
  });
});

describe("by when", () => {
  it("is ten minutes, rounded up to the next five, while the show is on or an hour either side", () => {
    const show = event("2026-12-23T20:00:00Z", "2026-12-23T21:00:00Z");
    expect(replyByFor(show, Date.parse("2026-12-23T20:02:00Z"))).toBe("2026-12-23T20:15:00.000Z");
    expect(replyByFor(show, Date.parse("2026-12-23T19:00:00Z"))).toBe("2026-12-23T19:10:00.000Z");
    expect(replyByFor(show, Date.parse("2026-12-23T21:59:00Z"))).toBe("2026-12-23T22:10:00.000Z");
  });

  it("is the next working noon in the event's own zone, at least four hours away", () => {
    const later = event("2027-01-20T23:00:00Z", "2027-01-21T01:00:00Z");
    expect(replyByFor(later, Date.parse("2026-12-23T12:00:00Z"))).toBe("2026-12-23T17:00:00.000Z"); // 7 am ET: noon today
    expect(replyByFor(later, Date.parse("2026-12-23T15:00:00Z"))).toBe("2026-12-24T17:00:00.000Z"); // 10 am ET: too close, tomorrow
    expect(replyByFor(later, Date.parse("2026-12-25T20:00:00Z"))).toBe("2026-12-28T17:00:00.000Z"); // Friday afternoon: Monday
  });

  it("never lands after the doors, and never less than half an hour away", () => {
    const tonight = event("2026-12-23T23:30:00Z", "2026-12-24T01:00:00Z");
    expect(replyByFor(tonight, Date.parse("2026-12-23T18:00:00Z"))).toBe("2026-12-23T22:30:00.000Z");
    expect(replyByFor(tonight, Date.parse("2026-12-23T22:20:00Z"))).toBe("2026-12-23T22:50:00.000Z");
  });

  it("names the zone and the day", () => {
    const now = Date.parse("2026-12-23T15:00:00Z");
    expect(replyByLabel("2026-12-24T17:00:00Z", NY, now)).toBe("12:00 PM EST on Thu, Dec 24");
    expect(replyByLabel("2026-12-23T20:15:00Z", NY, now)).toBe("3:15 PM EST today");
    expect(replyByLabel("2026-12-23T20:15:00Z", "Not/AZone", now)).toBe("3:15 PM EST today");
  });
});

describe("the money stop", () => {
  it("catches a price however it is written", () => {
    for (const text of ["Lead package, $15,000", "15k sponsorship", "20% off", "1,500 dollars", "a discount on booth two", "USD 900"]) expect(saysMoney(text), text).toBe(true);
  });
  it("lets an ordinary package through", () => {
    for (const text of ["Logo on the holding slide and one on-stage mention", "Two 30-second slots and 10 guest seats"]) expect(saysMoney(text), text).toBe(false);
  });
});
