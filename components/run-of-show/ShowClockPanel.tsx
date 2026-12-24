"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pressShowClockAction } from "@/lib/actions/showClockActions";
import type { ShowClockSnapshot } from "@/services/run-of-show/showClockService";
import { armStillValid, cueLevel, CUE_LABELS, formatCountdown, pressTarget, remainingNow, type CueLevel } from "@/services/run-of-show/showTimer";
import { pagePoll } from "@/lib/ui/pagePoll";

/**
 * The show clock on screen: a big countdown, the cue the speaker is owed, now and next, and (for
 * crew) the controls. One component for the crew deck, the speaker teleprompter and the green room.
 *
 * It keeps counting through a network blip. The server sends the time left at the instant it
 * answered; the browser counts down from there on its own monotonic clock (performance.now), so a
 * failed poll changes one small line ("Reconnecting") and never the number. The cue level is worked
 * out here from the same number, so 5 minutes, 1 minute, wrap and hard out still fire offline.
 * Polls run every 5 s and again the moment the browser says it is back online or the tab is shown.
 *
 * Advancing is two presses: the first arms the button for 5 seconds and names the segment it
 * moves to, the second sends it. The server then checks the press names the segment still on the
 * clock, so a double tap or a second operator cannot skip a segment by accident.
 */
const STYLES: Record<CueLevel, string> = {
  ok: "border-slate-300 bg-white text-slate-900",
  five: "border-amber-400 bg-amber-100 text-amber-950",
  one: "border-orange-500 bg-orange-100 text-orange-950",
  wrap: "border-red-600 bg-red-600 text-white",
  out: "border-red-800 bg-red-800 text-white",
};

type Received = { snapshot: ShowClockSnapshot; at: number };

export function ShowClockPanel({ eventId, initial, canControl = false, tone = "crew", mineSegmentIds = [] }: { eventId: string; initial: ShowClockSnapshot | null; canControl?: boolean; tone?: "crew" | "speaker"; mineSegmentIds?: string[] }) {
  const [received, setReceived] = useState<Received | null>(initial ? { snapshot: initial, at: typeof performance === "undefined" ? 0 : performance.now() } : null);
  const [now, setNow] = useState(() => (typeof performance === "undefined" ? 0 : performance.now()));
  const [stale, setStale] = useState(false);
  // The segment the crew member SAW when they armed Next. Confirm names this one, never a newer poll.
  const [armedSegmentId, setArmedSegmentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef<{ sig: string; key: string } | null>(null);
  const armTimer = useRef<number | undefined>(undefined);
  const pollNow = useRef<() => Promise<void>>(async () => {});

  const readClock = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/show/timer?eventId=${encodeURIComponent(eventId)}`, { cache: "no-store", signal });
      const json = await response.json();
      if (!response.ok || !json.ok) throw new Error("not ok");
      setReceived({ snapshot: json.clock as ShowClockSnapshot, at: performance.now() });
      setStale(false);
    } catch {
      if (!signal.aborted) setStale(true); // keep the last good copy and keep counting
    }
  }, [eventId]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(performance.now()), 250);
    const polling = pagePoll(readClock);
    pollNow.current = polling.run;
    const interval = window.setInterval(polling.run, 5_000);
    const wake = () => { if (document.visibilityState === "visible") void polling.run(); };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    void polling.run();
    return () => {
      polling.stop();
      window.clearInterval(tick);
      window.clearInterval(interval);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      window.clearTimeout(armTimer.current);
    };
  }, [readClock]);

  const snap = received?.snapshot;
  const remaining = snap ? remainingNow(snap, now - (received?.at ?? now)) : 0;
  const durationMs = snap?.segment?.durationMs ?? 0;
  const level: CueLevel = snap && snap.status !== "idle" && snap.status !== "ended" ? cueLevel(remaining, durationMs) : "ok";

  // If another phone moves the show while Next is armed, the arm is void: the crew member must look again.
  useEffect(() => {
    if (armedSegmentId && !armStillValid(armedSegmentId, snap?.segment?.id)) {
      setArmedSegmentId(null);
      window.clearTimeout(armTimer.current);
      setMessage("The show moved on while you were about to press. Look at the clock, then press Next again.");
    }
  }, [armedSegmentId, snap?.segment?.id]);

  async function press(action: "start" | "pause" | "resume" | "advance") {
    if (!snap || busy) return;
    const segmentId = pressTarget(action, { segmentId: snap.segment?.id, nextId: snap.next?.id }, armedSegmentId);
    if (!segmentId) return;
    const sig = `${action}:${segmentId}`;
    // The same press retried (the answer was lost) keeps its key, so it can only land once.
    if (pending.current?.sig !== sig) pending.current = { sig, key: crypto.randomUUID() };
    setBusy(true);
    setMessage("");
    try {
      const result = await pressShowClockAction({ eventId, segmentId, action, key: pending.current.key });
      if (result.ok) {
        pending.current = null;
        setReceived({ snapshot: result.snapshot, at: performance.now() });
        setStale(false);
      } else {
        pending.current = null;
        setMessage(result.error);
        void pollNow.current();
      }
    } catch {
      setMessage("No connection. That press was not confirmed: check the clock, then press again.");
    } finally {
      setBusy(false);
      setArmedSegmentId(null);
      window.clearTimeout(armTimer.current);
    }
  }

  function arm() {
    if (!snap?.segment) return;
    setArmedSegmentId(snap.segment.id);
    setMessage("");
    window.clearTimeout(armTimer.current);
    armTimer.current = window.setTimeout(() => setArmedSegmentId(null), 5_000);
  }

  if (!snap) {
    return (
      <section className="rounded-3xl border border-slate-300 bg-white p-4 shadow-sm sm:p-6" data-testid="show-clock" data-status="unknown">
        <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">Show clock</p>
        <p className="mt-2 text-sm text-slate-700" data-testid="show-clock-unknown">{stale ? "The show clock is not reachable yet. Reconnecting." : "Loading the show clock."}</p>
      </section>
    );
  }

  const big = tone === "speaker";
  const last = snap.segment ? snap.segment.index + 1 >= snap.total : false;
  return (
    <section className={`min-w-0 rounded-3xl border-2 p-4 shadow-sm sm:p-6 ${STYLES[level]}`} data-testid="show-clock" data-status={snap.status} data-level={level}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-black uppercase tracking-[0.25em] opacity-80">Show clock</p>
        {stale ? <p className="rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-white" data-testid="show-clock-reconnecting" role="status">Reconnecting. The clock keeps running.</p> : null}
      </div>
      {snap.status === "idle" ? (
        <div className="mt-3">
          <p className="text-2xl font-black" data-testid="show-clock-segment">Not started</p>
          <p className="mt-1 text-sm opacity-90" data-testid="show-clock-next">{snap.next ? `First up: ${snap.next.title}` : "No segments in this show yet."}</p>
        </div>
      ) : snap.status === "ended" ? (
        <div className="mt-3">
          <p className="text-2xl font-black" data-testid="show-clock-segment">The show is over</p>
        </div>
      ) : (
        <div className="mt-3 min-w-0">
          <p className="break-words text-lg font-black sm:text-2xl" data-testid="show-clock-segment">{snap.segment?.title}</p>
          <p className={`mt-1 font-mono font-black tabular-nums leading-none ${big ? "text-7xl sm:text-9xl" : "text-6xl sm:text-8xl"}`} data-testid="show-clock-countdown" aria-label="Time left">
            {formatCountdown(remaining)}
          </p>
          <p className="mt-3 text-lg font-black uppercase" data-testid="show-clock-cue" data-level={level} role="status">
            {snap.status === "paused" ? "Paused" : CUE_LABELS[level]}
          </p>
          {snap.segment && mineSegmentIds.includes(snap.segment.id) ? <p className="mt-2 text-base font-black" data-testid="show-clock-you">That is you. You are on now.</p> : snap.next && mineSegmentIds.includes(snap.next.id) ? <p className="mt-2 text-base font-black" data-testid="show-clock-you">You are next.</p> : null}
          <p className="mt-2 text-sm opacity-90" data-testid="show-clock-next">{snap.next ? `Next: ${snap.next.title}` : "This is the last segment."}</p>
          <p className="mt-1 text-xs opacity-75">Segment {(snap.segment?.index ?? 0) + 1} of {snap.total}</p>
        </div>
      )}
      {canControl ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="show-clock-controls">
          {snap.status === "idle" ? (
            <button type="button" disabled={busy || !snap.next} onClick={() => void press("start")} className="min-h-12 rounded-xl bg-slate-950 px-4 text-base font-bold text-white disabled:opacity-50" data-testid="show-clock-start">Start the show clock</button>
          ) : null}
          {snap.status === "running" ? (
            <button type="button" disabled={busy} onClick={() => void press("pause")} className="min-h-12 rounded-xl border-2 border-slate-900 bg-white px-4 text-base font-bold text-slate-950 disabled:opacity-50" data-testid="show-clock-pause">Pause</button>
          ) : null}
          {snap.status === "paused" ? (
            <button type="button" disabled={busy} onClick={() => void press("resume")} className="min-h-12 rounded-xl bg-slate-950 px-4 text-base font-bold text-white disabled:opacity-50" data-testid="show-clock-resume">Resume</button>
          ) : null}
          {snap.status === "running" || snap.status === "paused" ? (
            armedSegmentId ? (
              <button type="button" disabled={busy} onClick={() => void press("advance")} className="min-h-12 rounded-xl bg-red-700 px-4 text-base font-bold text-white disabled:opacity-50" data-testid="show-clock-advance-confirm">
                {last ? "Confirm: end the show" : `Confirm: go to ${snap.next?.title}`}
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={arm} className="min-h-12 rounded-xl border-2 border-slate-900 bg-white px-4 text-base font-bold text-slate-950 disabled:opacity-50" data-testid="show-clock-advance">
                {last ? "End the show" : "Next segment"}
              </button>
            )
          ) : null}
        </div>
      ) : null}
      {armedSegmentId ? <p className="mt-2 text-xs font-bold" data-testid="show-clock-armed">Press again within 5 seconds to confirm. Nothing happens until you do.</p> : null}
      {message ? <p className="mt-2 rounded-xl bg-white p-3 text-sm font-semibold text-red-800" role="alert" data-testid="show-clock-message">{message}</p> : null}
    </section>
  );
}
