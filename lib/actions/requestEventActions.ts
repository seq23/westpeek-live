"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { appendRequestEventRecord } from "@/services/events/requestEventStore";
import { createAuditLog } from "@/services/audit/createAuditLog";
import { markRequestAsSpam } from "@/services/event-intake/eventRequestPipeline";
import { draftEventForRequest, emailOwnerAboutRequest } from "@/services/events/requestEventFollowUp";
import { judgeEventRequest } from "@/services/events/requestSpamCheck";
import { siteCheckRun } from "@/lib/forms/siteCheckMark";
import { firstLinkField } from "@/lib/forms/linkFreeField";
import { isBudgetRange } from "@/types/eventRequest";
import { admitEventRequest } from "@/services/events/requestEventAdmission";
import { requestIpHash } from "@/services/access/gateAttemptLimiter";
import { TURNSTILE_RESPONSE_FIELD } from "@/lib/security/turnstile";

/**
 * Public event-request intake.
 *
 * This action used to end in an unconditional
 * `redirect("/request-event?status=received")`. Nothing on the path to it could
 * make it not run: the store returned the same record whether or not it had
 * persisted anything, `sendEmail` failures were swallowed into an audit log,
 * and `createAuditLog` swallows its own errors by design. So there were three
 * independent ways for a request to vanish, all of which still told the visitor
 * their request had been received.
 *
 * The rule now: the success page is reachable only if at least one durable
 * destination confirmed the request. Storage confirming is enough. Email
 * confirming is enough. Neither confirming is a failure, and it is shown as
 * one, with an address the visitor can use instead.
 *
 * Against spam (December 2026): a link in the name, company or kind of event is refused before
 * anything is written; a request without the bot check is stored and then read by the free model,
 * and one it calls spam is set aside with no email, no draft event and no client.
 */

function field(formData: FormData, key: string) {
  return String(formData.get(key) || "").trim();
}

export async function requestEventProduction(formData: FormData) {
  const name = field(formData, "name");
  const email = field(formData, "email");
  // Budget joined name and email as required on 16 Sep 2026. It is a band from a fixed list, so an
  // unrecognised value is a tampered form rather than a typo, and is refused the same way.
  const budgetRange = field(formData, "budgetRange");
  if (!name || !email || !email.includes("@") || !isBudgetRange(budgetRange)) redirect("/request-event?status=missing");

  // A web address or markup in a short field is refused before anything is written, mailed or drafted.
  const linkField = firstLinkField({ name, company: field(formData, "company"), eventType: field(formData, "eventType") });
  if (linkField) redirect(`/request-event?status=link&field=${linkField}`);

  // Nothing is written or sent until the sender is counted and the bot check has had its say
  // (services/events/requestEventAdmission.ts): every request mails the owner and makes a draft event.
  const { ip } = await requestIpHash({ headers: await headers() });
  const admission = await admitEventRequest({ ip, turnstileToken: String(formData.get(TURNSTILE_RESPONSE_FIELD) || "") });
  if (!admission.admitted) {
    console.error(`request-event: refused (${admission.reason})`);
    redirect(`/request-event?status=${admission.status}`);
  }

  // Built here and used below, so what is drafted and mailed never depends on what the store hands back.
  // A marked check runs the whole path below; it is only stored, drafted and titled as put away.
  const checkRun = siteCheckRun(formData);
  const record = {
    siteCheckRun: checkRun,
    id: `request-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name,
    email,
    company: field(formData, "company"),
    eventType: field(formData, "eventType"),
    eventDate: field(formData, "eventDate"),
    audienceSize: field(formData, "audienceSize"),
    livestreamNeeds: field(formData, "livestreamNeeds"),
    networkingNeeds: field(formData, "networkingNeeds"),
    sponsorExpoNeeds: field(formData, "sponsorExpoNeeds"),
    speakerCount: field(formData, "speakerCount"),
    supportLevel: field(formData, "supportLevel"),
    notes: field(formData, "notes"),
    budgetRange,
    requesterIpHash: admission.requesterIpHash,
    botCheck: admission.botCheck,
    createdAt: new Date().toISOString(),
  };
  const persisted = await appendRequestEventRecord(record);
  const unchecked = admission.botCheck === "unchecked";

  // Without the bot check the words are read before anybody is mailed. Set aside only when the row is
  // stored and the model plainly says spam; anything else takes the same path as every request.
  const verdict = unchecked && persisted.ok ? await judgeEventRequest(record) : undefined;
  // (A marked check is already put away, so there is no row to move; it is still not mailed or drafted.)
  if (verdict === "spam" && (checkRun || (await markRequestAsSpam(record.id)).ok)) {
    await createAuditLog({
      agencyId: "west-peek-productions",
      actorUserId: "system",
      actorRole: "system",
      action: "request_event_set_aside_as_spam",
      resourceType: "request_event_intake",
      resourceId: record.id,
      visibility: "internal_agency",
    });
    redirect("/request-event?status=received");
  }

  // Besides the inbox record, a draft event lands in the owner's workspace (best effort).
  const draftEventId = await draftEventForRequest(record);

  await createAuditLog({
    agencyId: "west-peek-productions",
    actorUserId: email,
    actorRole: "public_visitor",
    action: "request_event_production",
    resourceType: "request_event_intake",
    resourceId: record.id,
    visibility: "internal_agency",
    newValue: draftEventId ? { draftEventId } : undefined,
  });

  if (!persisted.ok) {
    // Storage failed. Record why, so a dropped request leaves a trace even when
    // the email path also fails. createAuditLog swallows its own errors, so
    // this is a best-effort breadcrumb rather than a guarantee — which is
    // exactly why it is not what the success decision is based on.
    await createAuditLog({
      agencyId: "west-peek-productions",
      actorUserId: "system",
      actorRole: "system",
      action: "request_event_persist_failed",
      resourceType: "request_event_intake",
      resourceId: record.id,
      visibility: "internal_agency",
      newValue: { reason: persisted.reason },
    });
    // createAuditLog does not forward newValue into the stored log, and it
    // swallows its own failures, so this is the line that actually reaches an
    // operator via `wrangler tail`.
    console.error(`request-event: intake not stored (${persisted.reason}) for ${record.id}`);
  }

  const emailDelivered = await emailOwnerAboutRequest(record, { unchecked, notChecked: unchecked && verdict !== "real", draftEventId });

  // Storage confirmed, or the notification was genuinely delivered. Either is a
  // real destination. Neither is not.
  if (persisted.ok || emailDelivered) redirect("/request-event?status=received");

  redirect("/request-event?status=failed");
}
