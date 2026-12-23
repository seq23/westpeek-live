"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { normalizeReturnEmail, requestReturnLink } from "@/services/attendees/attendeeReturnService";
import { requestIpHash } from "@/services/access/gateAttemptLimiter";

function clean(value: FormDataEntryValue | null) {
  return String(value || "").trim();
}

/**
 * "I already registered." One field, the email they used. A typed email alone restores NOTHING
 * (23 Dec 2026): it asks for a link that goes to that inbox, and the link, opened on this device,
 * brings the registration back (app/api/attendee-return).
 *
 * Every ask ends on the same page with the same words, registered or not, so nobody learns who is on
 * the list. The rate limit lives in the service, behind the same gate limiter as the access codes.
 */
export async function restoreRegistrationOnThisDeviceAction(formData: FormData) {
  const eventId = clean(formData.get("eventId"));
  const slug = clean(formData.get("slug")) || eventId;
  const email = normalizeReturnEmail(clean(formData.get("email")));
  if (!eventId) throw new Error("Returning to an event requires event identity.");
  const registerHref = `/events/${encodeURIComponent(slug)}/register`;
  if (!email.includes("@")) redirect(`${registerHref}?email=${encodeURIComponent(email.slice(0, 254))}`);

  // Same reason registration hydrates here: a server action can run in an isolate no page has warmed.
  await ensureRuntimeEvent(eventId);
  const { ip } = await requestIpHash({ headers: await headers() });
  const outcome = await requestReturnLink({ eventId, email, ip });

  if (outcome.status === "rate_limited") redirect(`${registerHref}?wait=${outcome.retryInSeconds}`);
  // Hit, miss and "could not send" all land here.
  redirect(`${registerHref}?sent=1&email=${encodeURIComponent(email.slice(0, 254))}`);
}
