import { BRAND_FROM_EMAIL } from "@/lib/brand";
import { unsubscribeUrl } from "@/services/email/emailSuppressionService";
import { unsubscribeFooterHtml, unsubscribeFooterText } from "@/services/email/groupEmailService";
import { buildProductionEmailRequest, sendProductionEmail } from "@/services/email/productionEmailService";
import { appUrl } from "@/services/miles/notifyOwner";
import { MILES_LABEL, MILES_STANDING_LINE } from "@/services/miles/voice";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { MilesTemplateId } from "@/types/miles";

/** The brand note: the sender name never shortens to "Miles" alone. */
export const MILES_FROM = `"${MILES_LABEL} at West Peek" <${BRAND_FROM_EMAIL}>`;

export interface MilesEmail {
  /** The send's own id: also the log row's, so the two can be read side by side. */
  id: string;
  template: MilesTemplateId;
  eventId?: string;
  eventName?: string;
  to: string;
  name?: string;
  subject: string;
  body: string;
  path: string;
  button: string;
  /** Attendee reminders are group mail and carry the one-tap unsubscribe. */
  unsubscribe: boolean;
}

/** One email through the app's own sender and send log. The standing line closes every one. */
export async function sendMilesEmail(email: MilesEmail): Promise<{ ok: true } | { ok: false; error: string }> {
  const request = buildProductionEmailRequest({
    workflowType: email.template === "morning_report" ? "miles_report" : "miles_reminder",
    to: email.to,
    recipientName: email.name,
    subject: email.subject,
    eventId: email.eventId,
    eventName: email.eventName,
    summary: `${email.body}\n\n${MILES_STANDING_LINE}`,
    actionUrl: appUrl(email.path),
    actionLabel: email.button,
  });
  request.from = MILES_FROM;
  if (email.unsubscribe) {
    const url = await unsubscribeUrl(appUrl(""), email.to);
    request.html += unsubscribeFooterHtml(url);
    request.text += unsubscribeFooterText(url);
    request.headers = { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  }
  const { log } = await sendProductionEmail(request);
  await getRuntimeStore().appendEmailSendLog({ ...log, id: `miles-${email.id}`, sentBy: MILES_LABEL }).catch((error) => {
    console.error(`[miles] send log row not written: ${error instanceof Error ? error.message : String(error)}`);
  });
  return log.status === "failed" ? { ok: false, error: log.failureReason || "The email service refused it." } : { ok: true };
}
