"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";
import { getCrewViewer } from "@/lib/auth/crewViewer";
import { getPublicStageStreamState } from "@/services/video/stageStreamStateService";
import { VENUE_GATE_MESSAGE, venueGateFor } from "@/services/venue/venueStateGate";
import type { RuntimeEventRecord } from "@/types/runtimeEvent";
import { requireLiveEventControlAccessForRequest } from "@/lib/auth/liveControlRequestGuard";
import { hmacSha256Base64Url } from "@/lib/security/portableCrypto";
import { crewRoleLabels } from "@/lib/auth/crewRolePermissions";
import { requestIpHash, takeGateAttempt } from "@/services/access/gateAttemptLimiter";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
import { answerAsk, listEventAsks, pressMiles, type MilesAnswer } from "@/services/miles/concierge";
import { isMilesSurface, mintVisitor, resolveMilesAsker } from "@/services/miles/asker";
import { addPhone, getPushKeys, sendAlert, turnOffPhone } from "@/services/miles/alerts";
import { askMiles } from "@/services/miles/chat";
import { MAX_QUESTION_LENGTH } from "@/services/miles/voice";
import { notifyOwner } from "@/services/miles/notifyOwner";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { setRemindersOn } from "@/services/miles/reminders";
import { sendTemplateTest } from "@/services/miles/templateTest";
import { setTemplateApproval } from "@/services/miles/templates";
import { saveSponsorPackage } from "@/services/miles/sponsorPackage";

const DOWN = "I can't answer right now. Please email info@westpeek.ventures and a person will help.";

export type MilesPressResult = Omit<Extract<MilesAnswer, { ok: true }>, "opened"> | { ok: false; error: string };

/**
 * The venue pages' own rule, held on the server: anyone can call an action straight, so a venue
 * that is not open to the public (draft, ended, archived) answers nobody but its own host. A read
 * that fails throws, and the caller saves nothing.
 */
async function venueNotOpen(event: RuntimeEventRecord): Promise<string | undefined> {
  const [stage, actor, viewer] = await Promise.all([getPublicStageStreamState(event.id, "main-stage"), getWorkspaceActor(), getCrewViewer(event.id)]);
  const gate = venueGateFor({ status: event.status, stageEnded: stage.streamStatus === "ENDED", isHost: Boolean(actor) || viewer.isHost });
  return gate === "open" ? undefined : VENUE_GATE_MESSAGE[gate];
}

const SIGN_IN_FIRST = "I can only answer the people this page belongs to. Enter with your own link first.";

/**
 * What is saved beside a typed question to count one network address: a keyed hash, never the
 * address. No server secret means nothing is saved (the per-person limits still hold). The variable
 * is read directly so the public development stand-in can never be the key.
 */
async function chatAddressKey(ip: string | undefined) {
  const secret = process.env.V5_ACCESS_COOKIE_SECRET;
  return ip && secret ? hmacSha256Base64Url(`miles-chat|${ip}`, secret) : "";
}

/**
 * A typed question. Who is asking comes from the signed cookies; the event, the model lane, the
 * country and every limit are decided on the server, so nothing the page sends can change them.
 */
export async function askMilesAction(input: { eventId: string; surface: string; question: string; key: string }): Promise<MilesPressResult> {
  const eventId = String(input?.eventId || "");
  const surface = String(input?.surface || "");
  const question = String(input?.question || "");
  if (!isMilesSurface(surface)) return { ok: false, error: DOWN };
  // A huge paste is dropped here, before anything reads or stores it.
  if (question.length > MAX_QUESTION_LENGTH * 2) return { ok: false, error: `Please keep your question to ${MAX_QUESTION_LENGTH} characters.` };
  try {
    const event = eventId.length <= 120 ? await ensureRuntimeEvent(eventId) : undefined;
    if (!event) return { ok: false, error: "I can't find this event." };
    // Every other page asks for the person's own signed code; the venue is the public one.
    const closed = surface === "venue" ? await venueNotOpen(event) : undefined;
    if (closed) return { ok: false, error: closed };
    let asker = await resolveMilesAsker(eventId, surface);
    if (!asker && surface !== "venue") return { ok: false, error: SIGN_IN_FIRST };
    const requestHeaders = await headers();
    const { ip } = await requestIpHash({ headers: requestHeaders });
    if (!asker || asker.role === "visitor") {
      if (!(await takeGateAttempt({ gate: "miles_ask", scope: event.id, ip })).allowed) return { ok: false, error: "That's a lot of questions. Give me a minute, then try again." };
      asker ||= await mintVisitor();
    }
    const answer = await askMiles({ eventId, question, key: String(input.key || ""), addressKey: await chatAddressKey(ip), country: requestHeaders.get("cf-ipcountry") || undefined }, asker);
    if (!answer.ok) return answer;
    if (answer.opened) notifyOwner(answer.opened, event);
    return { ok: true, reply: answer.reply, link: answer.link, ask: answer.ask };
  } catch (error) {
    console.error(`[miles] typed question failed: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, error: DOWN };
  }
}

/**
 * One tap on a concierge button. Who is asking comes from the signed cookies, never from the page.
 * Someone unregistered gets a random key for this browser and the gate limiter's count.
 */
export async function pressMilesAction(input: { eventId: string; surface: string; button: string; note?: string; topic?: string; key: string }): Promise<MilesPressResult> {
  const eventId = String(input?.eventId || "");
  const surface = String(input?.surface || "");
  if (!isMilesSurface(surface)) return { ok: false, error: DOWN };
  try {
    const event = eventId.length <= 120 ? await ensureRuntimeEvent(eventId) : undefined;
    if (!event) return { ok: false, error: "I can't find this event." };
    // Every other page asks for the person's own signed code; the venue is the public one.
    const closed = surface === "venue" ? await venueNotOpen(event) : undefined;
    if (closed) return { ok: false, error: closed };
    let asker = await resolveMilesAsker(eventId, surface);
    if (!asker && surface !== "venue") return { ok: false, error: SIGN_IN_FIRST };
    if (!asker || asker.role === "visitor") {
      const { ip } = await requestIpHash({ headers: await headers() });
      if (!(await takeGateAttempt({ gate: "miles_ask", scope: event.id, ip })).allowed) return { ok: false, error: "That's a lot of taps. Give me a minute, then try again." };
      asker ||= await mintVisitor();
    }
    const answer = await pressMiles({ eventId, button: String(input.button || ""), note: input.note === undefined ? undefined : String(input.note), topic: input.topic === undefined ? undefined : String(input.topic), key: String(input.key || "") }, asker);
    if (!answer.ok) return answer;
    if (answer.opened) notifyOwner(answer.opened, event);
    return { ok: true, reply: answer.reply, link: answer.link, ask: answer.ask };
  } catch (error) {
    // Nothing is claimed as sent when it may not have been.
    console.error(`[miles] press failed: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, error: DOWN };
  }
}

function field(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export type FormResult = { ok: boolean; message: string };

/**
 * A person answers an ask. The workspace answers any of them; crew whose role runs the show answer
 * the ones that belong to the event's host, never a client's or a sponsor's.
 */
export async function answerAskAction(_: FormResult | undefined, formData: FormData): Promise<FormResult> {
  const eventId = field(formData, "eventId");
  const ticketId = field(formData, "ticketId");
  try {
    const actor = await getWorkspaceActor();
    let repliedBy: string;
    if (actor) {
      const named = field(formData, "repliedBy").replace(/\s+/g, " ").trim().slice(0, 60);
      repliedBy = named || actor.label;
    } else {
      const auth = await requireLiveEventControlAccessForRequest(eventId, "log_incident");
      if (!auth.ok) return { ok: false, message: auth.error };
      const ticket = (await listEventAsks(eventId)).find((item) => item.id === ticketId);
      if (!ticket || (ticket.owner || "host") !== "host") return { ok: false, message: "Only the workspace can answer a sponsor's or a client's ask." };
      repliedBy = auth.crewRole ? crewRoleLabels[auth.crewRole] : "The event team";
    }
    const result = await answerAsk({ eventId, ticketId, reply: field(formData, "reply"), repliedBy });
    if (!result.ok) return { ok: false, message: result.error };
  } catch {
    return { ok: false, message: "The answer was not saved. Try again." };
  }
  for (const path of [`/app/events/${eventId}/inbox`, `/crew/events/${eventId}/run-of-show`]) revalidatePath(path);
  return { ok: true, message: "Sent. They can see your answer now." };
}

export async function saveSponsorPackageAction(_: FormResult | undefined, formData: FormData): Promise<FormResult> {
  const eventId = field(formData, "eventId");
  try {
    const actor = await getWorkspaceActor();
    if (!actor) return { ok: false, message: "Sign in to the workspace to save a package." };
    const result = await saveSponsorPackage({ eventId, guestId: field(formData, "guestId"), text: field(formData, "text"), updatedBy: actor.label });
    if (!result.ok) return { ok: false, message: result.error };
  } catch {
    return { ok: false, message: "The package was not saved. Try again." };
  }
  revalidatePath(`/app/events/${eventId}/sponsors`);
  return { ok: true, message: "Saved. Miles reads this back word for word." };
}

const SIGN_IN = "Sign in as the owner to change phone alerts.";

/** Phone alerts carry what clients write, so they follow the Settings page: the owner or signed-in staff, never an operator code. */
async function getSettingsActor() {
  const actor = await getWorkspaceActor();
  return actor?.kind === "operator" ? null : actor;
}

/** The public half of the app's push key: the browser needs it to subscribe. */
export async function phoneAlertKeyAction(): Promise<{ ok: true; publicKey: string } | { ok: false; error: string }> {
  if (!(await getSettingsActor())) return { ok: false, error: SIGN_IN };
  try {
    return { ok: true, publicKey: (await getPushKeys()).publicKey };
  } catch {
    return { ok: false, error: "Phone alerts could not be set up. Try again." };
  }
}

export async function turnOnPhoneAlertsAction(input: { endpoint: string; p256dh: string; auth: string; label: string }): Promise<FormResult> {
  const actor = await getSettingsActor();
  if (!actor) return { ok: false, message: SIGN_IN };
  try {
    const result = await addPhone({ endpoint: String(input?.endpoint || ""), p256dh: String(input?.p256dh || ""), auth: String(input?.auth || ""), label: String(input?.label || ""), addedBy: actor.label });
    if (!result.ok) return { ok: false, message: result.error };
  } catch {
    return { ok: false, message: "This phone was not saved. Try again." };
  }
  revalidatePath("/app/settings");
  return { ok: true, message: "Alerts are on for this phone. Send a test to be sure." };
}

export async function turnOffPhoneAlertsAction(endpoint: string): Promise<FormResult> {
  if (!(await getSettingsActor())) return { ok: false, message: SIGN_IN };
  try {
    await turnOffPhone(String(endpoint || ""));
  } catch {
    return { ok: false, message: "This phone was not switched off. Try again." };
  }
  revalidatePath("/app/settings");
  return { ok: true, message: "Alerts are off for this phone." };
}

export async function testPhoneAlertAction(): Promise<FormResult> {
  if (!(await getSettingsActor())) return { ok: false, message: SIGN_IN };
  try {
    const alert = await sendAlert({ kind: "test", title: "TEST alert from West Peek Live", body: "This is what a client ask or a show problem looks like.", url: "/app/settings#phone-alerts" });
    revalidatePath("/app/settings");
    if (!alert.accepted) return { ok: false, message: `The test did not go out: ${alert.lastError || "no phone took it"}.` };
    return { ok: true, message: `Test sent to ${alert.accepted} of ${alert.phones} phone${alert.phones === 1 ? "" : "s"}.` };
  } catch {
    return { ok: false, message: "The test did not go out. Try again." };
  }
}

/** The kill switch. Anyone in the workspace, the operator on shift included, can stop; allowing again follows Settings. */
export async function setMilesStoppedAction(_: FormResult | undefined, formData: FormData): Promise<FormResult> {
  const stopped = field(formData, "stopped") !== "no";
  const actor = stopped ? await getWorkspaceActor() : await getSettingsActor();
  if (!actor) return { ok: false, message: stopped ? "Sign in to the workspace to stop Miles's AI." : "Only the owner or signed-in staff can allow it again." };
  try {
    await getRuntimeStore().setMilesAiStopped({ stopped, changedBy: actor.label, changedAt: new Date().toISOString() });
  } catch {
    return { ok: false, message: stopped ? "The stop was NOT saved. Press it again." : "That was not saved. Miles's AI is still stopped." };
  }
  for (const path of ["/app/settings", "/app/capacity"]) revalidatePath(path);
  return { ok: true, message: stopped ? "Stopped. Miles makes no AI calls." : "Allowed again, inside the cap in force." };
}

/**
 * Yes, or no longer, to the exact words of one email. A partner's call (Scooter or Sequoia), so it takes
 * the owner login; staff and operators cannot. Anyone in the workspace can take a yes back.
 */
export async function approveMilesTemplateAction(_: FormResult | undefined, formData: FormData): Promise<FormResult> {
  const approved = field(formData, "approved") === "yes";
  const actor = await getWorkspaceActor();
  if (!actor || (approved && actor.kind !== "owner")) return { ok: false, message: approved ? "Only the owner login (Scooter or Sequoia) can approve this." : "Sign in to the workspace to stop this email." };
  try {
    const result = await setTemplateApproval({ id: field(formData, "template"), textHash: field(formData, "textHash"), approved, changedBy: actor.label });
    if (!result.ok) return { ok: false, message: result.error };
  } catch {
    return { ok: false, message: approved ? "That was not saved. Nothing will send." : "The stop was NOT saved. Press it again." };
  }
  revalidatePath("/app/settings");
  return { ok: true, message: approved ? "Approved. It sends only for events with reminders switched on." : "Stopped. This email no longer sends." };
}

/** One TEST copy to Sequoia's address on the team list. The form takes no address, so it can go nowhere else. */
export async function testMilesTemplateAction(_: FormResult | undefined, formData: FormData): Promise<FormResult> {
  if (!(await getSettingsActor())) return { ok: false, message: "Only the owner or signed-in staff can send a test." };
  try {
    return await sendTemplateTest(field(formData, "template"));
  } catch {
    return { ok: false, message: "The test did not go out. Try again." };
  }
}

/** One event's switch. Turning it on follows Settings; anyone in the workspace can turn it off. */
export async function setMilesRemindersAction(_: FormResult | undefined, formData: FormData): Promise<FormResult> {
  const on = field(formData, "on") === "yes";
  const eventId = field(formData, "eventId");
  const actor = on ? await getSettingsActor() : await getWorkspaceActor();
  if (!actor) return { ok: false, message: on ? "Only the owner or signed-in staff can switch reminders on." : "Sign in to the workspace to switch reminders off." };
  try {
    const result = await setRemindersOn({ eventId, on, changedBy: actor.label });
    if (!result.ok) return { ok: false, message: result.error };
  } catch {
    return { ok: false, message: on ? "That was not saved. Reminders are still off." : "The switch was NOT saved. Press it again." };
  }
  revalidatePath(`/app/events/${eventId}/communications`);
  return { ok: true, message: on ? "On. Miles sends the approved emails for this event." : "Off. Miles sends nothing more for this event." };
}
