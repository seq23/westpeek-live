import { getAgencySettings } from "@/services/agencies/agencySettingsService";
import { buildProductionEmailRequest, sendProductionEmail } from "@/services/email/productionEmailService";
import { afterResponse, sendAlert } from "@/services/miles/alerts";
import { replyByLabel } from "@/services/miles/handoff";
import { memberFor } from "@/services/miles/ownerReach";
import { MILES_STANDING_LINE } from "@/services/miles/voice";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import type { V6SupportRequestRuntimeEvent } from "@/services/runtime/runtimeStore";
import type { MilesAskOwner } from "@/types/miles";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";

/**
 * Tell the person who owns the ask (the hand-off table): Scooter by phone alert and email, Sequoia by
 * email, the event's host by the ticket on the crew's page. The address comes from the team list in
 * Settings, so none is written in this public repository; no address there means no email.
 */
export async function ownerEmail(owner: MilesAskOwner): Promise<string | undefined> {
  if (owner === "host") return undefined;
  const { members } = await getAgencySettings();
  return memberFor(members, owner)?.email.trim();
}

export function appUrl(path: string) {
  return `${(process.env.NEXT_PUBLIC_APP_URL || "https://westpeek.live").replace(/\/$/, "")}${path}`;
}

export const askPath = (eventId: string) => `/app/events/${eventId}/inbox#asks`;

async function emailOwner(ticket: V6SupportRequestRuntimeEvent, event: RuntimeEventRecord) {
  let sent = false;
  try {
    sent = await sendHandoff(ticket, event);
  } finally {
    if (!sent) await getRuntimeStore().markSupportRequestEmailNotSent({ id: ticket.id, eventId: ticket.eventId });
  }
}

async function sendHandoff(ticket: V6SupportRequestRuntimeEvent, event: RuntimeEventRecord) {
  const to = await ownerEmail(ticket.owner || "host");
  if (!to) return false;
  const by = ticket.replyBy ? replyByLabel(ticket.replyBy, event.timezone) : "soon";
  const request = buildProductionEmailRequest({
    workflowType: "miles_handoff",
    to,
    subject: `ACTION REQUIRED: ${ticket.askerRole} ask for ${event.name}, reply by ${by}`,
    eventId: ticket.eventId,
    eventName: event.name,
    recipientName: ticket.ownerName,
    summary: [
      `${ticket.askerName || `The ${ticket.askerRole}`} asked:\n${ticket.message}`,
      `(A) NOT LIVE UNTIL YOU REPLY: Miles told them you will answer by ${by}, and agreed to nothing.`,
      "(B) YOUR TO-DO: open the ask and type your answer. It shows on their page as yours.",
      MILES_STANDING_LINE,
    ].join("\n\n"),
    actionUrl: appUrl(askPath(ticket.eventId)),
  });
  const { log, result } = await sendProductionEmail(request);
  await getRuntimeStore().appendEmailSendLog({ ...log, id: `${log.id}-${ticket.id}`, eventId: ticket.eventId, sentBy: "Miles · AI producer" });
  return result.status === "sent" || result.status === "queued";
}

export function notifyOwner(ticket: V6SupportRequestRuntimeEvent, event: RuntimeEventRecord) {
  if (ticket.owner === "scooter") {
    afterResponse("client ask alert", () => sendAlert({ kind: "client_ask", eventId: ticket.eventId, ticketId: ticket.id, title: `${ticket.topic === "broken" ? "Not working" : "Client ask"}: ${event.name}`, body: ticket.message || ticket.subject, url: askPath(ticket.eventId) }));
  }
  if (ticket.owner !== "host") afterResponse("hand-off email", () => emailOwner(ticket, event));
}
