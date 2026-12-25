import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEAVING_HOLD_MS, pagePoll } from "@/lib/ui/pagePoll";

/** A read that stays open until it is aborted, and remembers the signal it was given. */
function heldRead() {
  const signals: AbortSignal[] = [];
  const read = vi.fn((signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  });
  return { read, signals };
}

describe("a poll's request is stopped by the page, never cut off by the browser", () => {
  let page: EventTarget;
  beforeEach(() => {
    page = new EventTarget();
    vi.stubGlobal("window", page);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("aborts every read in flight when the page is left", () => {
    const { read, signals } = heldRead();
    const polling = pagePoll(read);
    void polling.run();
    void polling.run();
    expect(signals.map((s) => s.aborted)).toEqual([false, false]);
    page.dispatchEvent(new Event("pagehide"));
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
  });

  it("aborts as soon as the page starts to leave, and keeps polling if it stays", () => {
    vi.useFakeTimers();
    const { read, signals } = heldRead();
    const polling = pagePoll(read);
    void polling.run();
    page.dispatchEvent(new Event("beforeunload"));
    expect(signals[0].aborted).toBe(true);
    vi.advanceTimersByTime(LEAVING_HOLD_MS); // the navigation was called off: a later tick reads
    void polling.run();
    expect(read).toHaveBeenCalledTimes(2);
    expect(signals[1].aborted).toBe(false);
    vi.useRealTimers();
  });

  it("starts nothing between the page starting to leave and the next one arriving", () => {
    vi.useFakeTimers();
    const { read } = heldRead();
    const polling = pagePoll(read);
    page.dispatchEvent(new Event("beforeunload"));
    vi.advanceTimersByTime(LEAVING_HOLD_MS - 1); // a slow next page: the old one is still on screen
    void polling.run();
    expect(read).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("starts nothing while the page is away, and reads again when it comes back", () => {
    const { read, signals } = heldRead();
    const polling = pagePoll(read);
    page.dispatchEvent(new Event("pageshow"));
    expect(read).toHaveBeenCalledTimes(0); // the first show of a page is not a return
    page.dispatchEvent(new Event("pagehide"));
    void polling.run();
    expect(read).toHaveBeenCalledTimes(0);
    page.dispatchEvent(new Event("pageshow"));
    expect(read).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);
  });

  it("aborts on unmount and never reads again", () => {
    const { read, signals } = heldRead();
    const polling = pagePoll(read);
    void polling.run();
    polling.stop();
    expect(signals[0].aborted).toBe(true);
    void polling.run();
    page.dispatchEvent(new Event("pagehide"));
    page.dispatchEvent(new Event("pageshow"));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("is used by every component that fetches on a timer", () => {
    // The heartbeat is the one exception: a keepalive request is not cut off by a page change.
    const keepalive = "components/video/StageClientHeartbeat.tsx";
    const files = fs
      .readdirSync("components", { recursive: true, encoding: "utf8" })
      .map((file) => path.join("components", file))
      .filter((file) => /\.tsx?$/.test(file));
    const polling = files.filter((file) => {
      const source = fs.readFileSync(file, "utf8");
      return source.includes("setInterval(") && source.includes("fetch(");
    });
    expect(polling.length).toBeGreaterThanOrEqual(10);
    expect(fs.readFileSync(keepalive, "utf8")).toContain("keepalive: true");
    expect(polling.filter((file) => file !== keepalive && !fs.readFileSync(file, "utf8").includes("pagePoll("))).toEqual([]);
  });
});
