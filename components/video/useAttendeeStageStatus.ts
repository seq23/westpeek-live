"use client";
import { useEffect, useState } from "react";
import type { AttendeeStageStatus } from "@/services/venue/attendeeStageStatus";

export type AttendeeStageStatusSnapshot = AttendeeStageStatus & { attendeeId: string | null; updatedAt?: string };

/**
 * Polls the attendee's OWN stage status (~5s) so "Requested" becomes "Approved" and "Approved"
 * becomes "Removed by the crew" without a reload. Off for anyone who is not a registered attendee.
 */
export function useAttendeeStageStatus(eventId: string, roomId: string, initial: AttendeeStageStatusSnapshot | undefined, enabled: boolean, intervalMs = 5_000) {
  const [snapshot, setSnapshot] = useState<AttendeeStageStatusSnapshot | undefined>(initial);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // The request in flight is ours to abort when the page is left (unmount, or the browser unloading it), so WebKit has
    // no navigation-cancelled fetch to report as a page error. A page restored from the back/forward cache polls again.
    let inFlight: AbortController | null = null;
    async function poll() {
      const mine = new AbortController();
      inFlight = mine;
      try {
        const response = await fetch(`/api/attendee-live/mine?eventId=${encodeURIComponent(eventId)}&roomId=${encodeURIComponent(roomId)}`, { cache: "no-store", signal: mine.signal });
        const json = await response.json();
        if (!cancelled && json.ok) setSnapshot(json as AttendeeStageStatusSnapshot);
      } catch {
        // keep the last good snapshot (an AbortError from leaving the page lands here too)
      }
    }
    const abortInFlight = () => inFlight?.abort();
    poll();
    const interval = window.setInterval(poll, intervalMs);
    window.addEventListener("pagehide", abortInFlight);
    return () => { cancelled = true; abortInFlight(); window.clearInterval(interval); window.removeEventListener("pagehide", abortInFlight); };
  }, [eventId, roomId, enabled, intervalMs]);
  return snapshot;
}
