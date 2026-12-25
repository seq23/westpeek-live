import { getEnv } from "@/lib/env";
import { emailLinkOrigin } from "@/lib/runtime/appBaseUrl";
import { createAuditLog } from "@/services/audit/createAuditLog";
import { sendEmail } from "@/services/email/emailService";
import { escapeHtml } from "@/services/email/emailWorkflowTemplates";
import { attachEventToRequest } from "@/services/event-intake/eventRequestPipeline";
import { createEventRecord } from "@/services/events/eventRepository";
import type { RequestEventRecord } from "@/services/events/requestEventStore";
import { budgetRangeLabel } from "@/types/eventRequest";

/**
 * What a request that is being taken seriously gets: a draft event in the workspace and an email to
 * the owner. The public form runs it, and so does "bring it back" for a request the spam check set
 * aside, so the two can never drift apart.
 */
type FollowUpRequest = Omit<RequestEventRecord, "createdAt">;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

function notificationRecipient() {
  const env = getEnv();
  if (env.EMAIL_REPLY_TO) return env.EMAIL_REPLY_TO;
  const from = env.EMAIL_FROM || "";
  const match = from.match(/<([^>]+)>/);
  return match ? match[1] : from;
}

/**
 * A planned (LATER) draft event, so the request is actionable without retyping it. Best effort: a
 * failure here never changes what the visitor is told, which rests on the stored row and the email.
 */
export async function draftEventForRequest(record: FollowUpRequest): Promise<string | undefined> {
  try {
    const draft = await createEventRecord({
      name: `${record.company || record.name} — ${record.eventType || "event"} request`.slice(0, 120),
      when: "later",
      eventType: record.eventType?.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "webinar",
      // A marked check makes no client and its draft starts put away.
      clientName: record.siteCheckRun ? undefined : record.company || undefined,
      bornArchived: Boolean(record.siteCheckRun),
      startAt: record.eventDate && !Number.isNaN(new Date(record.eventDate).getTime()) ? new Date(record.eventDate).toISOString() : undefined,
      description: [record.audienceSize && `Audience: ${record.audienceSize}`, record.notes].filter(Boolean).join(" · ").slice(0, 240) || undefined,
      source: "request",
    }, { kind: "user", id: `request:${record.email}`, label: `${record.name} via /request-event`, role: "public_visitor" });
    // Link the draft back to the request, so the instruction emails sent after payment carry THAT
    // event's codes rather than a second event nobody created. Best effort like the draft itself.
    await attachEventToRequest(record.id, draft.id).catch(() => undefined);
    return draft.id;
  } catch (error) {
    console.error(`request-event: draft event not created for ${record.id}: ${errorMessage(error)}`);
    return undefined;
  }
}

/**
 * True only when the real provider said "sent". MockEmailProvider returns provider "mock" and
 * discards the message, which is what happens whenever RESEND_API_KEY or EMAIL_FROM is unset on the
 * Worker, and an unconfigured mailer must never look like a delivered one.
 */
export async function emailOwnerAboutRequest(record: FollowUpRequest, options: { unchecked: boolean; notChecked?: boolean; draftEventId?: string }): Promise<boolean> {
  const to = notificationRecipient();
  if (!to) return false;
  const { name, email } = record;
  const draftLink = options.draftEventId ? `${emailLinkOrigin()}/app/events/${options.draftEventId}` : "";
  // The bot check did not run and the spam check did not call it real (most often it did not answer).
  const warning = [
    record.siteCheckRun ? 'Marked as a test by its sender: it is not on the Requests list. Open "checks hidden" there to see it.' : "",
    options.notChecked ? "Not checked: the bot check did not run, and the spam check could not say this is real." : "",
  ].filter(Boolean).join(" ");
  try {
    const result = await sendEmail({
      to,
      // An unchecked request came in without the bot check (most often an ad blocker); the owner sees that before opening it.
      subject: `New West Peek Live event request${record.siteCheckRun ? " (marked as a test)" : ""}${options.notChecked ? " (not checked)" : options.unchecked ? " (bot check not run)" : ""}: ${name.replace(/\s+/g, " ").slice(0, 120)}`,
      replyTo: email,
      // Every value here was typed by a stranger, so it is escaped before it becomes markup in the owner's inbox.
      html: `<h1>New event request</h1>${warning ? `<p><strong>${warning}</strong></p>` : ""}${[
        ["Name", name],
        ["Email", email],
        ["Company", record.company || ""],
        ["Event type", record.eventType || ""],
        ["Date", record.eventDate || ""],
        ["Audience", record.audienceSize || ""],
        ["Budget", budgetRangeLabel(record.budgetRange)],
        ["Notes", record.notes || ""],
        ...(draftLink ? [["Draft event", draftLink]] : []),
      ].map(([label, value]) => `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`).join("")}`,
      text: `New event request${warning ? `
${warning}` : ""}
Name: ${name}
Email: ${email}
Company: ${record.company || ""}
Event type: ${record.eventType || ""}
Date: ${record.eventDate || ""}
Audience: ${record.audienceSize || ""}
Budget: ${budgetRangeLabel(record.budgetRange)}
Notes: ${record.notes || ""}${draftLink ? `
Draft event: ${draftLink}` : ""}`,
    });
    return result.provider === "resend" && result.status === "sent";
  } catch (error) {
    await createAuditLog({
      agencyId: "west-peek-productions",
      actorUserId: "system",
      actorRole: "system",
      action: "request_event_notification_failed",
      resourceType: "request_event_intake",
      resourceId: record.id,
      visibility: "internal_agency",
      newValue: { reason: errorMessage(error) },
    });
    console.error(`request-event: notification failed for ${record.id}: ${errorMessage(error)}`);
    return false;
  }
}
