"use server";

import { redirect } from "next/navigation";
import { firstLinkField } from "@/lib/forms/linkFreeField";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { recordAnalyticsEvent } from "@/services/analytics/analyticsEventService";
import { getEventConfig, isSampleEvent } from "@/services/events/eventConfigRepository";
import { publicEventState } from "@/services/events/eventStateResolver";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { findEventRecord } from "@/services/events/eventRepository";
import { registerOrUpdateAttendee } from "@/services/attendees/attendeeRegistrationService";
import { createAttendeeSession } from "@/services/attendees/attendeeSessionService";
import { upsertAttendeeAgendaIntent } from "@/services/attendees/attendeeAgendaIntentService";
import { siteCheckRun } from "@/lib/forms/siteCheckMark";

function clean(value: FormDataEntryValue | null) {
  return String(value || "").trim();
}

function cleanList(value: FormDataEntryValue | null) {
  return clean(value)
    .split(/\n|,/) 
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function checkedValues(formData: FormData, key: string) {
  return formData.getAll(key).map((value) => String(value).trim()).filter(Boolean);
}

export async function submitEventRegistration(formData: FormData) {
  const eventId = clean(formData.get("eventId"));
  const slug = clean(formData.get("slug"));
  const email = clean(formData.get("email"));
  const name = clean(formData.get("name"));
  const company = clean(formData.get("company"));
  const title = clean(formData.get("title"));
  const personalWebsite = clean(formData.get("personalWebsite"));
  const socialLinks = cleanList(formData.get("socialLinks"));
  const reasonForAttending = clean(formData.get("reasonForAttending"));
  const interestingFact = clean(formData.get("interestingFact"));
  const topicsOfInterest = cleanList(formData.get("topicsOfInterest"));
  const networkingGoals = clean(formData.get("networkingGoals"));
  const networkingOptIn = formData.get("networkingOptIn") === "on";
  const plannedSessionIds = checkedValues(formData, "plannedSessionIds");
  const plannedBreakoutIds = checkedValues(formData, "plannedBreakoutIds");
  const plannedSponsorBoothIds = checkedValues(formData, "plannedSponsorBoothIds");
  const wantsSessionReminders = formData.get("wantsSessionReminders") === "on";

  if (!eventId || !slug) throw new Error("Registration requires event identity.");
  if (!email.includes("@")) throw new Error("Registration requires a valid email address.");
  if (!name || !company) throw new Error("Registration requires name and company/affiliation.");
  // These three show on the People page and reach the crew: words only, as on the event request form.
  const linked = firstLinkField({ name, company, title });
  if (linked) redirect(`/events/${encodeURIComponent(slug)}/register?link=${linked}`);
  // A runtime-created event must be hydrated in THIS request: a server action can run in a fresh
  // isolate where no page has loaded the overlay yet, and registration then failed with
  // "unconfigured event" for a real Room (found by the two-browser networking journey, 16 Sep 2026).
  await ensureRuntimeEvent(eventId);
  const event = getEventConfig(eventId);
  if (!event) throw new Error(`Cannot register for unconfigured event ${eventId}.`);
  // A finished sample event takes nobody, whatever form sent this: its page says registration is closed.
  if (isSampleEvent(event.slug) && publicEventState(event.slug) === "ended") redirect(`/events/${encodeURIComponent(event.slug)}/register`);

  const createdAt = new Date().toISOString();
  const result = await registerOrUpdateAttendee({ eventId, email, name, company, title, personalWebsite, socialLinks, reasonForAttending, interestingFact, topicsOfInterest, networkingGoals, networkingOptIn, siteCheckRun: siteCheckRun(formData) });
  await createAttendeeSession(result.profile);
  if (!result.siteCheck) await upsertAttendeeAgendaIntent({ eventId, attendeeId: result.profile.attendeeId, plannedSessionIds, plannedBreakoutIds, plannedSponsorBoothIds, wantsSessionReminders });

  await getRuntimeStore().appendRegistration({
    id: `registration-${eventId}-${result.profile.attendeeId}-${Date.now()}`,
    eventId,
    attendeeEmailHash: result.profile.emailHash,
    status: result.siteCheck ? "cancelled" : "submitted",
    displayName: name,
    company,
    title,
    personalWebsite,
    socialLinks,
    reasonForAttending,
    interestingFact,
    createdAt,
  });

  // A new sign-up can push the audience past a plan (Resend Free's 100 a day, LiveKit Build's 100
  // connections): log the NOTICE once, on the sign-up that crossed it.
  if (!result.siteCheck && result.duplicateBehavior === "created") {
    await import("@/services/capacity/livekitPlanFitService")
      .then(async (mod) => {
        const record = await findEventRecord(eventId);
        if (!record) return;
        const audience = await mod.registeredAudience(eventId);
        await mod.noticeEventPlanFit(record, { previousAudience: Math.max(0, audience - 1) });
      })
      .catch(() => undefined);
  }

  if (!result.siteCheck) await recordAnalyticsEvent({
    eventId,
    kind: "registration_submitted",
    subjectId: result.profile.attendeeId,
    metadata: {
      duplicateBehavior: result.duplicateBehavior,
      plannedSessionCount: plannedSessionIds.length,
      plannedBreakoutCount: plannedBreakoutIds.length,
      plannedSponsorBoothCount: plannedSponsorBoothIds.length,
      profileCompleted: Boolean(reasonForAttending || interestingFact || socialLinks.length || topicsOfInterest.length || networkingGoals),
    },
  }).catch(() => undefined);

  redirect(`/venue/${eventId}/lobby?registered=1`);
}
