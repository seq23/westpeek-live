"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { requestIpHash, takeGateAttempt } from "@/services/access/gateAttemptLimiter";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { listEventAsks, OPEN_VISITOR_ASKS_PER_EVENT } from "@/services/miles/concierge";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { recordAnalyticsEvent } from "@/services/analytics/analyticsEventService";
import { getCurrentAttendeeIdentity, getCurrentAttendeeProfile } from "@/services/attendees/attendeeSessionService";

/**
 * The help form lands on the same crew list and morning report as Miles' buttons, so someone who
 * never registered is counted the same way: a few a minute per address, and one shared ceiling per
 * event. Anything that cannot be read is "failed", never "sent".
 */
async function visitorAskState(eventId: string): Promise<"ok" | "busy" | "failed"> {
  try {
    const event = eventId.length <= 120 ? await ensureRuntimeEvent(eventId) : undefined;
    if (!event) return "failed";
    const { ip } = await requestIpHash({ headers: await headers() });
    if (!(await takeGateAttempt({ gate: "miles_ask", scope: event.id, ip })).allowed) return "busy";
    const open = (await listEventAsks(eventId)).filter((ticket) => ticket.status !== "resolved" && ticket.askerRole === "visitor");
    return open.length >= OPEN_VISITOR_ASKS_PER_EVENT ? "busy" : "ok";
  } catch (error) {
    console.error("[help-request] could not check the limits:", error instanceof Error ? error.message : error);
    return "failed";
  }
}

export async function submitHelpRequestAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "");
  const subject = String(formData.get("subject") || "").trim().slice(0, 120);
  const topic = String(formData.get("topic") || "support").trim().slice(0, 60);
  const message = String(formData.get("message") || "").trim().slice(0, 2000);
  if (!eventId || !subject) throw new Error("Help request requires event ID and subject.");
  const identity = await getCurrentAttendeeIdentity(eventId).catch(() => undefined);
  const page = `/venue/${encodeURIComponent(eventId)}/help`;
  if (!identity) {
    const state = await visitorAskState(eventId);
    if (state !== "ok") redirect(`${page}?help=${state}`);
  }
  let saved = false;
  try {
    await getRuntimeStore().appendSupportRequest({
      id: `support-${eventId}-${identity?.attendeeId || "guest"}-${Date.now()}`,
      eventId,
      subject: `${topic}: ${subject}`,
      status: "open",
      createdAt: new Date().toISOString(),
      attendeeId: identity?.attendeeId,
      // What they wrote used to be dropped here: the crew got a subject line and nothing else.
      message: [subject, message].filter(Boolean).join("\n"),
      askerRole: identity ? "attendee" : "visitor",
      askerKey: identity?.attendeeId,
      askerName: identity ? [identity.displayName, identity.company].filter(Boolean).join(", ") : undefined,
      owner: "host",
    });
    saved = true;
    await recordAnalyticsEvent({ eventId, kind: "support_requested", subjectId: identity?.attendeeId, metadata: { topic, subjectLength: subject.length, attendeeId: identity?.attendeeId || "guest", attendeeDisplayName: identity?.displayName || "Guest" } }).catch(() => undefined);
  } catch (error) {
    // No error page: the person is told it did not send, and how to reach us instead.
    console.error("[help-request] not saved:", error instanceof Error ? error.message : error);
  }
  revalidatePath(`/venue/${eventId}/help`);
  redirect(`${page}?help=${saved ? "sent" : "failed"}`);
}

export async function submitSponsorLeadAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "");
  const boothId = String(formData.get("boothId") || "");
  const interest = String(formData.get("interest") || "");
  if (!eventId || !boothId) throw new Error("Sponsor lead requires event ID and booth ID.");
  const profile = await getCurrentAttendeeProfile(eventId);
  if (!profile) redirect(`/events/${eventId}/register?reason=sponsor-opt-in`);

  const allowedFields = ["attendeeId", "name", "company", "title", "personalWebsite", "topicsOfInterest", "networkingGoals"];
  await getRuntimeStore().appendSponsorLeadOptIn({
    id: `sponsor-lead-${eventId}-${boothId}-${profile.attendeeId}-${Date.now()}`,
    eventId,
    attendeeId: profile.attendeeId,
    sponsorBoothId: boothId,
    allowedFields,
    createdAt: new Date().toISOString(),
  });
  await recordAnalyticsEvent({ eventId, kind: "sponsor_cta_clicked", subjectId: profile.attendeeId, metadata: { boothId, interestLength: interest.length, allowedFields: allowedFields.join(","), source: "intentional_sponsor_booth_opt_in" } }).catch(() => undefined);
  await recordAnalyticsEvent({ eventId, kind: "attendee_visited_sponsor_booth", subjectId: profile.attendeeId, metadata: { boothId } }).catch(() => undefined);
  revalidatePath(`/venue/${eventId}/expo/${boothId}`);
}
