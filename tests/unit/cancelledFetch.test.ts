import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { guardCancelledPrefetch, isCancelledPrefetch, CANCELLED_PREFETCH, NAVIGATION_GRACE_MS, type FindingLike } from "../e2e/helpers/cancelledFetch";

const PREFETCH = "/localhost:3000/production-access?_rsc=7DNaBadpOh8QbdBh due to access control checks.";
const PREFETCH_QUERY = "/localhost:3000/production-access/operator?next=%2Fapp%2Fowner&_rsc=7DNaBadpOh8QbdBh due to access control checks.";
const POLL = "/localhost:3000/api/attendee-live/mine?eventId=event-summit&roomId=main-stage due to access control checks.";
const finding = (message: string, kind = "pageerror"): FindingLike => ({ kind, message });

describe("which WebKit page errors a navigation explains", () => {
  const during = { startedAt: 1000, settledAt: null };
  it("excuses the RSC prefetch error only while a navigation is under way", () => {
    expect(isCancelledPrefetch(finding(PREFETCH), 1500, during)).toBe(true);
    expect(isCancelledPrefetch(finding(PREFETCH), 1500, { startedAt: null, settledAt: null })).toBe(false);
    expect(isCancelledPrefetch(finding(PREFETCH), 900, during)).toBe(false);
  });
  it("stops excusing it one second after the page has committed", () => {
    const settled = { startedAt: 1000, settledAt: 2000 };
    expect(isCancelledPrefetch(finding(PREFETCH), 3000, settled)).toBe(true);
    expect(isCancelledPrefetch(finding(PREFETCH), 3001, settled)).toBe(false);
  });
  it("excuses nothing else: not the stage poll, not another kind, not another message", () => {
    expect(isCancelledPrefetch(finding(PREFETCH_QUERY), 1500, during)).toBe(true);
    expect(isCancelledPrefetch(finding(POLL), 1500, during)).toBe(false);
    expect(isCancelledPrefetch(finding(PREFETCH, "console"), 1500, during)).toBe(false);
    expect(isCancelledPrefetch(finding("TypeError: undefined is not an object (evaluating 'a.b')"), 1500, during)).toBe(false);
    expect(isCancelledPrefetch(finding("/localhost:3000/production-access due to access control checks."), 1500, during)).toBe(false);
  });
});

// A page that emits what Playwright emits, and a watcher that pushes one finding per pageerror, as walk-watch does.
function fakePage(sink: FindingLike[]) {
  const page = new EventEmitter() as EventEmitter & { mainFrame: () => unknown };
  const frame = {};
  page.mainFrame = () => frame;
  // attached AFTER the guard, like walk-watch.mjs in loadTools
  const watcher = () => page.on("pageerror", (e: { message: string }) => { sink.push(finding(e.message)); });
  const navigate = () => { page.emit("request", { isNavigationRequest: () => true, frame: () => frame }); };
  const commit = () => { page.emit("framenavigated", frame); };
  return { page, watcher, navigate, commit };
}

describe("the guard on a real page's events", () => {
  it("the same message on a page that is not navigating stays an open finding", async () => {
    const sink: FindingLike[] = [];
    const { page, watcher } = fakePage(sink);
    guardCancelledPrefetch(page as never, sink); watcher();
    page.emit("pageerror", { message: PREFETCH });
    await Promise.resolve();
    expect(sink).toHaveLength(1);
    expect(sink[0].allowedBy).toBeUndefined();
  });
  it("is excused when a navigation request started first, and a later one on the settled page is not", async () => {
    const sink: FindingLike[] = [];
    let now = 0;
    const { page, watcher, navigate, commit } = fakePage(sink);
    guardCancelledPrefetch(page as never, sink, () => now); watcher();
    now = 100; navigate();
    now = 300; page.emit("pageerror", { message: PREFETCH });
    await Promise.resolve();
    expect(sink[0].allowedBy).toBe(CANCELLED_PREFETCH);
    now = 400; commit();
    now = 400 + NAVIGATION_GRACE_MS + 50; page.emit("pageerror", { message: PREFETCH });
    await Promise.resolve();
    expect(sink[1].allowedBy).toBeUndefined();
  });
  it("a subframe navigation request does not open the window", async () => {
    const sink: FindingLike[] = [];
    const { page, watcher } = fakePage(sink);
    guardCancelledPrefetch(page as never, sink); watcher();
    page.emit("request", { isNavigationRequest: () => true, frame: () => ({}) });
    page.emit("pageerror", { message: PREFETCH });
    await Promise.resolve();
    expect(sink[0].allowedBy).toBeUndefined();
  });
});

describe("the stage poll cancels its own request", () => {
  const src = readFileSync(join(process.cwd(), "components/video/useAttendeeStageStatus.ts"), "utf8");
  const shared = readFileSync(join(process.cwd(), "lib/ui/pagePoll.ts"), "utf8");
  // The stage poll runs on the shared page poll; pagePoll.test.ts proves what that helper does.
  it("hands each fetch an abort signal, aborts it on pagehide and on unmount, and lets go of the listener", () => {
    expect(src).toMatch(/pagePoll\(async \(signal\) =>/);
    expect(src).toMatch(/cache: "no-store", signal \}/);
    expect(src).toMatch(/cancelled = true; polling\.stop\(\)/);
    expect(shared).toMatch(/addEventListener\("pagehide", leave\)/);
    expect(shared).toMatch(/removeEventListener\("pagehide", leave\)/);
  });
});
