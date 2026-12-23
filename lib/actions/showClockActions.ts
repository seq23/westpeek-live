"use server";

import { revalidatePath } from "next/cache";
import { requireShowControl } from "@/lib/actions/showControlAuth";
import { pressShowClock, type PressResult } from "@/services/run-of-show/showClockService";

/**
 * A crew press on the show clock: start, pause, resume or advance. The role check is the same one
 * the run-of-show marks use ("advance_run_of_show"), so a role that cannot mark a segment live
 * cannot start the clock either. The page sends the segment it SAW on the clock and a retry key;
 * the service refuses a stale press and treats a repeated key as the same press.
 */
export async function pressShowClockAction(input: { eventId: string; segmentId: string; action: string; key: string; reason?: string }): Promise<PressResult> {
  const eventId = String(input?.eventId || "");
  let actorRole: string;
  try {
    actorRole = (await requireShowControl(eventId, "advance_run_of_show")).role;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "You cannot call this show." };
  }
  let result: PressResult;
  try {
    result = await pressShowClock({ eventId, segmentId: String(input?.segmentId || ""), action: String(input?.action || ""), key: String(input?.key || ""), reason: input?.reason === undefined ? undefined : String(input.reason), actorRole });
  } catch {
    // The store failed: say so. The press may or may not have landed, and the page will not guess.
    return { ok: false, error: "The show clock could not be saved. Check the clock above before pressing again." };
  }
  if (result.ok && !result.duplicate) {
    for (const path of [`/app/events/${eventId}/run-of-show`, `/crew/events/${eventId}/run-of-show`, `/speaker/events/${eventId}`, `/venue/${eventId}/lobby`]) revalidatePath(path);
  }
  return result;
}
