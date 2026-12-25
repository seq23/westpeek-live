import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The public-page walk of 25 Dec 2026: what a guest reads on their phone before a show has to be
 * true. One test per fault, on the page or action the guest actually meets.
 */
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
// A registered guest, when a test sets one: the stage gives them a grant with both switches off.
const guest = vi.hoisted(() => ({ identity: undefined as { attendeeId: string; displayName: string } | undefined }));
vi.mock("@/services/attendees/attendeeSessionService", async (original) => {
  const real = await original<typeof import("@/services/attendees/attendeeSessionService")>();
  return { ...real, getCurrentAttendeeIdentity: async (eventId: string) => guest.identity ?? real.getCurrentAttendeeIdentity(eventId) };
});
// No cookie of any kind: a person holding a link and nothing more.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));
// The welcome shows only once the browser has looked for a dismissal, so a server render has
// nothing of it. A marker stands in its place, so that the order around it can be read.
vi.mock("@/components/venue/VenueWelcome", async () => {
  const react = await import("react");
  return { VenueWelcome: (props: { sample?: boolean }) => react.createElement("aside", { "data-testid": "venue-welcome", "data-sample": String(Boolean(props.sample)) }) };
});

import * as AgendaPage from "@/app/events/[slug]/agenda/page";
import * as EventPage from "@/app/events/[slug]/page";
import * as RegisterPage from "@/app/events/[slug]/register/page";
import JoinPage, { metadata as joinTitle } from "@/app/join/page";
import PricingPage from "@/app/pricing/page";
import { metadata as requestTitle } from "@/app/request-event/page";
import CrewGate from "@/app/production-access/crew/page";
import OperatorGate from "@/app/production-access/operator/page";
import SpecialGuestGate from "@/app/production-access/special-guest/page";
import LobbyPage from "@/app/venue/[eventId]/lobby/page";
import PeoplePage from "@/app/venue/[eventId]/people/page";
import ReplayPage from "@/app/venue/[eventId]/replay/page";
import { metadata as stageTitle } from "@/app/venue/[eventId]/stage/page";
import { GateExit } from "@/components/access/GateExit";
import { BreakoutRoomCard } from "@/components/venue/BreakoutRoomCard";
import { MainStageExperience } from "@/components/venue/MainStageExperience";
import { SponsorBoothCard } from "@/components/venue/SponsorBoothCard";
import { SupportEscalationPanel } from "@/components/venue/SupportEscalationPanel";
import { VenueLobbyDashboard } from "@/components/venue/VenueLobbyDashboard";
import { submitEventRegistration } from "@/lib/actions/registrationActions";
import type { WorkspaceActor } from "@/lib/auth/workspaceActor";
import { demoShowStartMs } from "@/lib/mock/demoSchedule";
import { demoSummitBooths, demoSummitSessions } from "@/lib/mock/demoSummit";
import demoAgenda from "@/data/events/demo/agenda.json";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { HOW_IT_WORKS_DEFAULTS } from "@/services/content/howItWorksDefaults";
import { createEventRecord } from "@/services/events/eventRepository";
import { publicEventState } from "@/services/events/eventStateResolver";
import { ensureRuntimeEvent, resetOverlayForTests } from "@/services/events/runtimeEventOverlay";
import { FileRuntimeStore } from "@/services/runtime/fileRuntimeStore";
import { setRuntimeStoreForTests } from "@/services/runtime/runtimeStoreFactory";
import { buildVirtualVenueModel } from "@/services/venue";
import { appendLiveRoomChatMessage, listLiveRoomChatMessages } from "@/services/venue/liveChatService";

const owner: WorkspaceActor = { kind: "owner", id: "owner", label: "Owner", role: "owner" };

/** The server renderer cannot call an async component, so the tree is resolved first. */
async function resolveTree(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveTree));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<{ children?: unknown }>;
  if (typeof element.type === "function") {
    let out: unknown;
    try { out = (element.type as (props: unknown) => unknown)(element.props); } catch { out = undefined; }
    if (out && typeof (out as Promise<unknown>).then === "function") return resolveTree(await out);
    if (out !== undefined) return resolveTree(out);
  }
  if (element.props?.children !== undefined) return cloneElement(element, undefined, await resolveTree(element.props.children) as ReactElement);
  return element;
}
const markup = async (node: unknown) => renderToStaticMarkup((await resolveTree(await node)) as ReactElement);

async function open(route: { default: (props: never) => unknown }, slug: string) {
  const element = await (route.default as (props: unknown) => unknown)({ params: Promise.resolve({ slug }) });
  const stream = await renderToReadableStream(element as ReactNode);
  await stream.allReady;
  return new Response(stream).text();
}

const venue = (eventId: string, query: Record<string, string> = {}) => ({ params: Promise.resolve({ eventId }), searchParams: Promise.resolve(query) });

let realEventId: string;
beforeEach(async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wpl-truth-"));
  process.env.AGENCY_EVENT_OS_RUNTIME_STORE = "file";
  setRuntimeStoreForTests(new FileRuntimeStore(path.join(tempDir, "runtime.json")));
  resetOverlayForTests();
  const event = await createEventRecord({ name: `Truth Summit ${Date.now()}`, when: "now", timezone: "America/Chicago" }, owner);
  await ensureRuntimeEvent(event.id);
  realEventId = event.id;
});

describe("F1 our TEST rows stay off the sample event's public pages", () => {
  const say = (eventId: string) => appendLiveRoomChatMessage({ eventId, roomKind: "main_stage", roomId: "stage", attendeeId: "writer", displayName: "Checker", message: "TEST automated check" });
  const list = (eventId: string, viewer: "attendee" | "crew" = "attendee", who?: string) => listLiveRoomChatMessages(eventId, "main_stage", "stage", viewer, who);

  it("hides a TEST chat message from other visitors, never from its writer or the crew", async () => {
    await say("event-summit");
    expect(await list("event-summit")).toHaveLength(0);
    expect(await list("event-summit", "attendee", "writer")).toHaveLength(1);
    expect(await list("event-summit", "crew")).toHaveLength(1);
  });

  it("shows every row on a real event", async () => {
    await say(realEventId);
    expect(await list(realEventId)).toHaveLength(1);
  });

  it("leaves a TEST person off the People page", async () => {
    await registerOrUpdateAttendee({ eventId: "event-summit", email: "checker@example.com", name: "TEST post-land-check", company: "TEST QA", networkingOptIn: true } as Parameters<typeof registerOrUpdateAttendee>[0]);
    await registerOrUpdateAttendee({ eventId: "event-summit", email: "guest@example.com", name: "Testimony Grant", company: "Acme", networkingOptIn: true } as Parameters<typeof registerOrUpdateAttendee>[0]);
    const html = await markup(PeoplePage(venue("event-summit")));
    expect(html).toContain("Testimony Grant");
    expect(html).not.toContain("TEST post-land-check");
  });
});

describe("F2 and F8 the sample venue says it is a sample", () => {
  it("promises no live video or recording", async () => {
    const stage = await markup(MainStageExperience({ model: buildVirtualVenueModel("event-summit") }));
    expect(stage).toContain("No live video here");
    expect(await markup(ReplayPage(venue("event-summit") as never))).toContain("No recording");
    expect(await markup(MainStageExperience({ model: buildVirtualVenueModel(realEventId) }))).not.toContain("No live video here");
  });

  it("frames the picture promise as show day and drops the sound button on a sample stage only", async () => {
    const sample = await markup(MainStageExperience({ model: buildVirtualVenueModel("event-summit") }));
    const real = await markup(MainStageExperience({ model: buildVirtualVenueModel(realEventId) }));
    expect(sample).toContain("On a real show day, if the picture refreshes");
    expect(sample).not.toContain('data-testid="stage-sound-toggle"');
    expect(real).toContain("If the picture refreshes");
    expect(real).not.toContain("On a real show day");
    expect(real).toContain('data-testid="stage-sound-toggle"');
  });

  it("tells a registered guest on the sample stage the same, with no sound button", async () => {
    guest.identity = { attendeeId: "attendee-truth-guest", displayName: "TEST Guest" };
    try {
      const sample = await markup(MainStageExperience({ model: buildVirtualVenueModel("event-summit") }));
      expect(sample).not.toContain('data-testid="stage-sound-toggle"');
      expect(sample).toContain('data-sample="true"');
      const real = await markup(MainStageExperience({ model: buildVirtualVenueModel(realEventId) }));
      expect(real).toContain('data-testid="stage-sound-toggle"');
      expect(real).toContain('data-sample="false"');
    } finally {
      guest.identity = undefined;
    }
  });

  it("promises no show in the sample lobby, and still does in a real one", async () => {
    const sample = await markup(LobbyPage(venue("event-summit")));
    const real = await markup(LobbyPage(venue(realEventId)));
    expect(sample).toContain("no show plays here");
    expect(sample).not.toContain("Until it starts");
    expect(sample).toContain('data-sample="true"');
    expect(real).toContain("Until it starts");
    expect(real).toContain('data-sample="false"');
    const { welcomeThings } = await vi.importActual<typeof import("@/components/venue/VenueWelcome")>("@/components/venue/VenueWelcome");
    expect(welcomeThings("event-summit", { live: false, networkingOpen: true, sample: true })[0].line).toContain("This sample has none");
    expect(welcomeThings(realEventId, { live: false, networkingOpen: true })[0].line).toBe("The show plays on the main stage when it starts.");
  });

  it("carries the sample line inside the venue, and a real venue does not", async () => {
    expect(await markup(LobbyPage(venue("event-summit")))).toContain('data-testid="venue-sample-line"');
    expect(await markup(LobbyPage(venue(realEventId)))).not.toContain('data-testid="venue-sample-line"');
  });
});

describe("F3 and F4 one demo clock and one demo schedule", () => {
  it("keeps the same start time across page loads, with the panel still on", () => {
    const step = 45 * 60_000;
    const boundary = Math.ceil(Date.UTC(2027, 0, 5, 15) / step) * step + 75 * 60_000;
    expect(demoShowStartMs(boundary + 60_000)).toBe(demoShowStartMs(boundary + step - 1));
    for (const at of [boundary, boundary + step - 1, boundary + 60_000]) {
      const into = (at - demoShowStartMs(at)) / 60_000;
      expect(into).toBeGreaterThanOrEqual(75);
      expect(into).toBeLessThan(120);
    }
  });

  it("gives the event page and the venue the same sessions at the same times", () => {
    const sessions = demoSummitSessions();
    const pageZero = Date.parse(demoAgenda.sessions.find((row) => row.id === "session-doors")?.startsAt || "");
    const venueZero = Date.parse(sessions.find((row) => row.id === "session-doors")?.startAt || "");
    expect(Number.isFinite(pageZero) && Number.isFinite(venueZero)).toBe(true);
    for (const listed of demoAgenda.sessions) {
      const shown = sessions.find((session) => session.id === listed.id);
      expect(shown?.name, listed.id).toBe(listed.title);
      expect(Date.parse(shown?.startAt || "") - venueZero, listed.id).toBe(Date.parse(listed.startsAt) - pageZero);
    }
    expect(demoAgenda.sessions.map((session) => session.id)).toContain("session-opening");
  });
});

describe("F5 the owner's own gate does not send a person in a circle", () => {
  it("offers the owner gate from other gates and no console link on itself", () => {
    expect(renderToStaticMarkup(createElement(GateExit, {}))).toContain('href="/production-access/owner"');
    expect(renderToStaticMarkup(createElement(GateExit, {}))).not.toContain('href="/app/owner"');
    expect(renderToStaticMarkup(createElement(GateExit, { here: "owner" }))).not.toContain("Owner console");
  });
});

describe("F6 and F7 a finished sample event takes nobody and offers no replay it lacks", () => {
  it("reads as ended once its last session is over, and not a moment before", () => {
    // Its one session starts at 15:00 on 12 June and names no end, so it is over a day later.
    const over = Date.parse("2026-06-13T15:00:00Z");
    expect(publicEventState("leadership-reset-webinar", over)).toBe("ended");
    expect(publicEventState("leadership-reset-webinar", over - 1)).not.toBe("ended");
    expect(publicEventState("demo", Date.parse("2099-01-01T00:00:00Z"))).not.toBe("ended");
  });

  it("never ends a real event by its date", () => {
    expect(publicEventState(realEventId, Date.parse("2099-01-01T00:00:00Z"))).not.toBe("ended");
  });

  it("offers no registration on its pages", async () => {
    expect(await open(EventPage as never, "leadership-reset-webinar")).not.toContain('href="/events/leadership-reset-webinar/register"');
    expect(await open(RegisterPage as never, "leadership-reset-webinar")).toContain("has finished");
  });

  it("refuses a registration sent to it anyway", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ eventId: "leadership-reset-webinar", slug: "leadership-reset-webinar", email: "guest@example.com", name: "Dana Guest", company: "Acme" })) form.set(key, value);
    await expect(submitEventRegistration(form)).rejects.toMatchObject({ digest: expect.stringContaining("/events/leadership-reset-webinar/register;") });
  });

  it("shows no replay button where there is no recording", async () => {
    const html = await open(EventPage as never, "premium-workshop-intensive");
    expect(html).not.toContain("Open replay");
    expect(html).toContain("There is no recording of it");
  });
});

describe("F9 to F11 words a guest can use", () => {
  it("keeps internal wording off the public pages", async () => {
    const pages = [
      await open(EventPage as never, "demo"),
      await markup(SupportEscalationPanel({} as never)),
      await markup(CrewGate({ searchParams: Promise.resolve({}) } as never)),
      await markup(OperatorGate({ searchParams: Promise.resolve({}) } as never)),
      await markup(SpecialGuestGate({ searchParams: Promise.resolve({}) } as never)),
    ].join("\n");
    for (const internal of ["main_stage", "issued privately", "report access are configured", "tracked as runtime events", "Operator Packet"]) expect(pages).not.toContain(internal);
  });

  it("promises no booth chat and names a sponsor once on its card", () => {
    expect(demoSummitBooths.map((booth) => booth.description).join(" ")).not.toMatch(/booth chat/i);
    const card = renderToStaticMarkup(createElement(SponsorBoothCard, { booth: { id: "b", name: "Acme Cloud", headline: "Acme Cloud", description: "Acme Cloud", href: "/x", ctaLabel: "Visit booth" } }));
    expect(card.match(/Acme Cloud/g)).toHaveLength(1);
  });

  it("calls a later breakout later, and lists only the breakout rooms", () => {
    const room = { id: "r", title: "Room", description: "", hostName: "Host", capacity: 10, currentCount: 0, status: "open" as const, href: "/x" };
    expect(renderToStaticMarkup(createElement(BreakoutRoomCard, { room }))).toContain("Opens later");
    expect(buildVirtualVenueModel("event-summit").breakouts.map((breakout) => breakout.id).sort()).toEqual(["breakout-session-breakout-a", "breakout-session-breakout-b", "breakout-session-breakout-c"]);
  });
});

describe("F12 the lobby greets before it asks", () => {
  it("puts the welcome above the code card and the mobile note", async () => {
    const html = await markup(LobbyPage(venue(realEventId)));
    const welcome = html.indexOf('data-testid="venue-welcome"');
    expect(welcome).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="vip-code-card"')).toBeGreaterThan(welcome);
    expect(html.indexOf("Mobile note:")).toBeGreaterThan(welcome);
    expect(html.indexOf("Browser check:")).toBeGreaterThan(welcome);
    // The real welcome greets; it does not tell a person with no registration that they are in.
    expect(fs.readFileSync("components/venue/VenueWelcome.tsx", "utf8")).not.toMatch(/You(&rsquo;|’|')re in/);
  });

  it("answers a tried code at the top, once", async () => {
    const html = await markup(LobbyPage(venue(realEventId, { vip: "no" })));
    expect(html.match(/data-testid="vip-code-card"/g)).toHaveLength(1);
    expect(html.indexOf('data-testid="vip-code-card"')).toBeLessThan(html.indexOf('data-testid="venue-welcome"'));
  });

  it("still renders the lobby body", async () => {
    expect(await markup(VenueLobbyDashboard({ model: buildVirtualVenueModel(realEventId) }))).toContain("Mobile note:");
  });
});

describe("F13, F14 and F16 the pricing and help pages", () => {
  it("asks only for what the request form can take, and stacks its table on a phone", () => {
    const html = renderToStaticMarkup(createElement(PricingPage));
    expect(html).toContain("put the last three in its Notes");
    expect(html).not.toContain("seven inputs above");
    expect(html).not.toMatch(/(?<!sm:)min-w-\[34rem\]/);
    expect(html).toContain("sm:table-cell");
  });

  it("never tells a guest that a code must be typed in capitals", () => {
    const help = JSON.stringify(HOW_IT_WORKS_DEFAULTS);
    expect(help).not.toMatch(/(It is|Both are) uppercase/);
    expect(help).toContain("Capitals, spaces and dashes do not matter");
  });
});

describe("F15 every public page names itself in the tab", () => {
  it("titles the pages", async () => {
    expect(joinTitle.title).toBe("Join an event | West Peek Live");
    expect(requestTitle.title).toBe("Plan an event | West Peek Live");
    expect(stageTitle.title).toBe("Stage | West Peek Live");
    expect(JoinPage).toBeTypeOf("function");
    const event = await EventPage.generateMetadata({ params: Promise.resolve({ slug: "leadership-reset-webinar" }) });
    const agenda = await AgendaPage.generateMetadata({ params: Promise.resolve({ slug: "leadership-reset-webinar" }) });
    expect(event.title).toMatch(/^.+ \| West Peek Live$/);
    expect(agenda.title).toBe(`Agenda | ${event.title}`);
  });
});
