import type { MilesAiCall, MilesAiSettings, MilesChat, MilesChatLimits, MilesFreeLimits, MilesAlert, MilesCheck, MilesClientMemory, MilesMessage, MilesPushKeys, MilesPushPhone, MilesSend, MilesTemplateApproval } from "@/types/miles";
import { withNetworkingGoalIntent } from "@/services/speed-networking/networkingGoalIntent";
import type { AuditLog } from "@/types/core";
import type { V4AnalyticsEvent, V4RoomFallbackState } from "@/types/v4";
import type { StageStreamEvent, StageStreamState } from "@/types/stageStream";
import type { EventBackupRoomRecord } from "@/types/backupRoom";
import type { SupersededCodeRecord } from "@/types/supersededCode";
import type { LiveChatMessage, LiveChatModerationState, LiveChatRateState } from "@/types/liveChat";
import type { AttendeeLiveCapability, AttendeeLiveControlState } from "@/types/attendeeLive";
import type { AttendeeProfile } from "@/types/attendeeRegistration";
import type { AttendeeAgendaIntent, AttendeePermission, AttendeeSession, SponsorLeadOptIn } from "@/types/attendeeSession";
import type { AgencySettingsRecord, RuntimeClientRecord, RuntimeEventRecord } from "@/types/runtimeEvent";
import type { HouseDefaultsRecord } from "@/types/houseDefaults";
import type { EventRequestBotCheck, EventRequestRecord } from "@/types/eventRequest";
import type { HowItWorksAudience, HowItWorksPageRecord } from "@/types/howItWorks";
import type { EventGuestStateRecord, SpecialGuestProfile, SpecialGuestRole } from "@/types/specialGuest";
import type { SpeedNetworkingMatchRecord, SpeedNetworkingQueueEntry } from "@/types/speedNetworking";
import type { EventAssetRecord } from "@/types/eventAssets";
import type { SupplierEventLink, SupplierRecord } from "@/types/suppliers";
import type { EmailGroupSend, EmailUnsubscribeRecord } from "@/types/emailAudience";
import type { EmailSendLog } from "@/types/emailProduction";
import type { EventTemplateRecord } from "@/types/eventTemplates";
import type { ContactRecord } from "@/types/attendeeRegistration";
import { emptyRuntimeSnapshot, MILES_SEND_TRIES, type RuntimeStore, type V5AccessAttemptRuntimeEvent, type V5FallbackRuntimeEvent, type V6EmailRuntimeEvent, type V6IncidentRuntimeEvent, type V6RegistrationRuntimeEvent, type V6RunOfShowRuntimeEvent, type V6ShowTimerRuntimeEvent, type V6RuntimeSnapshot, type V6SupportRequestRuntimeEvent } from "./runtimeStore";

declare const require: undefined | ((moduleName: string) => unknown);

type FsLike = {
  existsSync: (path: string) => boolean;
  mkdirSync: (path: string, options: { recursive: boolean }) => void;
  readFileSync: (path: string, encoding: string) => string;
  renameSync: (from: string, to: string) => void;
  writeFileSync: (path: string, body: string, encoding: string) => void;
};

type PathLike = {
  dirname: (path: string) => string;
  join: (...parts: string[]) => string;
};

let memorySnapshot = emptyRuntimeSnapshot();

function getNodeFs(): FsLike | undefined {
  try {
    if (typeof require !== "function") return undefined;
    return require("fs") as FsLike;
  } catch {
    return undefined;
  }
}

function getNodePath(): PathLike | undefined {
  try {
    if (typeof require !== "function") return undefined;
    return require("path") as PathLike;
  } catch {
    return undefined;
  }
}

function defaultRuntimePath() {
  const path = getNodePath();
  return path ? path.join(process.cwd(), ".runtime-data", "agency-event-os-runtime.json") : "agency-event-os-runtime-memory-only.json";
}

function cloneSnapshot(snapshot: V6RuntimeSnapshot): V6RuntimeSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as V6RuntimeSnapshot;
}

function readSnapshotFile(filePath: string): V6RuntimeSnapshot {
  const fs = getNodeFs();
  if (!fs) return cloneSnapshot(memorySnapshot);
  if (!fs.existsSync(filePath)) return emptyRuntimeSnapshot();
  // Local file store only. A read that lands between another dev-server process's write and rename
  // can see a torn file; re-read a few times before giving up (three attendee pages polling
  // networking every 5s surfaced this once, 16 Sep 2026). Production uses D1.
  let parsed: Partial<V6RuntimeSnapshot> | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < 5 && !parsed; attempt += 1) {
    try { parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<V6RuntimeSnapshot>; } catch (error) { lastError = error; }
  }
  if (!parsed) throw lastError instanceof Error ? lastError : new Error("Runtime snapshot file could not be read.");
  return {
    ...emptyRuntimeSnapshot(),
    ...parsed,
    fallbackStates: Array.isArray(parsed.fallbackStates) ? parsed.fallbackStates : [],
    stageStreamStates: Array.isArray(parsed.stageStreamStates) ? parsed.stageStreamStates : [],
    stageStreamEvents: Array.isArray(parsed.stageStreamEvents) ? parsed.stageStreamEvents : [],
    liveChatMessages: Array.isArray(parsed.liveChatMessages) ? parsed.liveChatMessages : [],
    liveChatModerationStates: Array.isArray(parsed.liveChatModerationStates) ? parsed.liveChatModerationStates : [],
    attendeeProfiles: Array.isArray(parsed.attendeeProfiles) ? parsed.attendeeProfiles : [],
    attendeeSessions: Array.isArray(parsed.attendeeSessions) ? parsed.attendeeSessions : [],
    attendeeAgendaIntents: Array.isArray(parsed.attendeeAgendaIntents) ? parsed.attendeeAgendaIntents : [],
    sponsorLeadOptIns: Array.isArray(parsed.sponsorLeadOptIns) ? parsed.sponsorLeadOptIns : [],
    attendeePermissions: Array.isArray(parsed.attendeePermissions) ? parsed.attendeePermissions : [],
    attendeeLiveCapabilities: Array.isArray(parsed.attendeeLiveCapabilities) ? parsed.attendeeLiveCapabilities : [],
    attendeeLiveControlStates: Array.isArray(parsed.attendeeLiveControlStates) ? parsed.attendeeLiveControlStates : [],
    specialGuestProfiles: Array.isArray(parsed.specialGuestProfiles) ? parsed.specialGuestProfiles : [],
    eventGuestStates: Array.isArray(parsed.eventGuestStates) ? parsed.eventGuestStates : [],
    speedNetworkingEntries: Array.isArray(parsed.speedNetworkingEntries) ? parsed.speedNetworkingEntries : [],
    speedNetworkingMatches: Array.isArray(parsed.speedNetworkingMatches) ? parsed.speedNetworkingMatches : [],
    contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
    suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
    supplierEventLinks: Array.isArray(parsed.supplierEventLinks) ? parsed.supplierEventLinks : [],
    runtimeEvents: Array.isArray(parsed.runtimeEvents) ? parsed.runtimeEvents : [],
    runtimeClients: Array.isArray(parsed.runtimeClients) ? parsed.runtimeClients : [],
    agencySettings: Array.isArray(parsed.agencySettings) ? parsed.agencySettings : [],
    houseDefaults: Array.isArray(parsed.houseDefaults) ? parsed.houseDefaults : [],
    eventRequests: Array.isArray(parsed.eventRequests) ? parsed.eventRequests : [],
    howItWorksPages: Array.isArray(parsed.howItWorksPages) ? parsed.howItWorksPages : [],
    eventCodeHistory: Array.isArray(parsed.eventCodeHistory) ? parsed.eventCodeHistory : [],
  };
}

function writeSnapshotFile(filePath: string, snapshot: V6RuntimeSnapshot) {
  const fs = getNodeFs();
  const path = getNodePath();
  if (!fs || !path) {
    memorySnapshot = cloneSnapshot(snapshot);
    return;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, filePath);
}

export class FileRuntimeStore implements RuntimeStore {
  readonly kind = "file" as const;
  private readonly filePath: string;

  constructor(filePath = process.env.AGENCY_EVENT_OS_RUNTIME_STORE_PATH || defaultRuntimePath()) {
    this.filePath = filePath;
  }

  private read() {
    return readSnapshotFile(this.filePath);
  }

  private write(snapshot: V6RuntimeSnapshot) {
    writeSnapshotFile(this.filePath, snapshot);
  }

  async appendAuditLog(log: AuditLog) {
    const snapshot = this.read();
    snapshot.auditLogs.push(log);
    this.write(snapshot);
    return log;
  }

  async appendAccessAttempt(event: V5AccessAttemptRuntimeEvent) {
    const snapshot = this.read();
    snapshot.accessAttempts.push(event);
    this.write(snapshot);
    return event;
  }

  async appendAnalyticsEvent(event: V4AnalyticsEvent) {
    const snapshot = this.read();
    snapshot.analyticsEvents.push(event);
    this.write(snapshot);
    return event;
  }

  async appendFallbackEvent(event: V5FallbackRuntimeEvent) {
    const snapshot = this.read();
    snapshot.fallbackEvents.push(event);
    this.write(snapshot);
    return event;
  }

  async getFallbackState(key: string) {
    const snapshot = this.read();
    return snapshot.fallbackStates.find((state) => `${state.eventId}:${state.roomType}` === key);
  }

  async setFallbackState(key: string, state: V4RoomFallbackState) {
    const snapshot = this.read();
    snapshot.fallbackStates = snapshot.fallbackStates.filter((item) => `${item.eventId}:${item.roomType}` !== key);
    snapshot.fallbackStates.push(state);
    this.write(snapshot);
    return state;
  }

  async appendIncident(event: V6IncidentRuntimeEvent) {
    const snapshot = this.read();
    const stored: V6IncidentRuntimeEvent = { ...event, source: event.source || "manual", updatedAt: event.updatedAt || event.createdAt, resolvedAt: event.resolvedAt ?? (event.status === "resolved" ? event.createdAt : undefined) };
    snapshot.incidentEvents.push(stored);
    this.write(snapshot);
    return event;
  }

  async listIncidents(eventId: string) {
    return this.read().incidentEvents
      .filter((item) => item.eventId === eventId)
      .map((item) => ({ ...item, source: item.source || "manual" }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateIncidentStatus(input: { id: string; eventId: string; status: V6IncidentRuntimeEvent["status"]; updatedAt: string }) {
    const snapshot = this.read();
    const found = snapshot.incidentEvents.find((item) => item.id === input.id && item.eventId === input.eventId);
    if (!found) return undefined;
    found.status = input.status;
    found.updatedAt = input.updatedAt;
    found.resolvedAt = input.status === "resolved" ? input.updatedAt : undefined;
    this.write(snapshot);
    return { ...found, source: found.source || "manual" };
  }

  async appendSupportRequest(event: V6SupportRequestRuntimeEvent) {
    const snapshot = this.read();
    snapshot.supportRequests.push(event);
    this.write(snapshot);
    return event;
  }

  async listSupportRequests(eventId: string) {
    return this.read().supportRequests.filter((item) => item.eventId === eventId).map((item) => ({ ...item, source: item.source || "form" })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async markSupportRequestEmailNotSent(input: { id: string; eventId: string }) {
    const snapshot = this.read();
    const found = snapshot.supportRequests.find((item) => item.id === input.id && item.eventId === input.eventId);
    if (!found) return;
    found.emailNotSent = true;
    this.write(snapshot);
  }

  async answerSupportRequest(input: { id: string; eventId: string; reply: string; repliedBy: string; repliedAt: string }) {
    const snapshot = this.read();
    const found = snapshot.supportRequests.find((item) => item.id === input.id && item.eventId === input.eventId);
    if (!found) return undefined;
    // The first answer stands; a second press gets it back unchanged.
    if (found.status !== "resolved") {
      Object.assign(found, { status: "resolved", reply: input.reply, repliedBy: input.repliedBy, repliedAt: input.repliedAt });
      this.write(snapshot);
    }
    return { ...found };
  }

  async appendMilesMessage(message: MilesMessage) {
    const snapshot = this.read();
    snapshot.milesMessages = [...(snapshot.milesMessages || []), message];
    this.write(snapshot);
    return message;
  }

  async listMilesMessages(eventId: string, limit: number) {
    return (this.read().milesMessages || []).filter((item) => item.eventId === eventId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async countMilesMessagesSince(input: { eventId: string; askerKey: string; since: string }) {
    return (this.read().milesMessages || []).filter((item) => item.eventId === input.eventId && item.askerKey === input.askerKey && item.createdAt >= input.since).length;
  }

  async upsertMilesPhone(phone: MilesPushPhone) {
    const snapshot = this.read();
    snapshot.milesPhones = [...(snapshot.milesPhones || []).filter((item) => item.id !== phone.id), phone];
    this.write(snapshot);
    return phone;
  }

  async listMilesPhones() {
    return [...(this.read().milesPhones || [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async setMilesAlert(alert: MilesAlert) {
    const snapshot = this.read();
    const before = (snapshot.milesAlerts || []).find((item) => item.id === alert.id);
    // The phone's "shown" stamp can land before the sender writes its own result: never lose it.
    const stored = { ...alert, shownAt: before?.shownAt || alert.shownAt };
    snapshot.milesAlerts = [...(snapshot.milesAlerts || []).filter((item) => item.id !== alert.id), stored];
    this.write(snapshot);
    return stored;
  }

  async markMilesAlertShown(id: string, shownAt: string) {
    const snapshot = this.read();
    const found = (snapshot.milesAlerts || []).find((item) => item.id === id);
    if (!found) return false;
    if (!found.shownAt) {
      found.shownAt = shownAt;
      this.write(snapshot);
    }
    return true;
  }

  async listMilesAlerts(limit: number) {
    return [...(this.read().milesAlerts || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async getMilesPushKeys() {
    return this.read().milesPushKeys;
  }

  async createMilesPushKeys(keys: MilesPushKeys) {
    const snapshot = this.read();
    if (snapshot.milesPushKeys) return snapshot.milesPushKeys;
    snapshot.milesPushKeys = keys;
    this.write(snapshot);
    return keys;
  }

  /** The same first row migration 0012 writes. */
  async getMilesAiSettings(): Promise<MilesAiSettings> {
    return this.read().milesAiSettings || { capLive: false, eventCap: 25_000_000, monthCap: 75_000_000, stopped: false };
  }

  async setMilesAiStopped(input: { stopped: boolean; changedBy: string; changedAt: string }) {
    const settings = await this.getMilesAiSettings();
    const snapshot = this.read();
    snapshot.milesAiSettings = { ...settings, ...input };
    this.write(snapshot);
  }

  async reserveMilesAiCall(call: Pick<MilesAiCall, "id" | "eventId" | "month" | "cost" | "createdAt">) {
    const settings = await this.getMilesAiSettings();
    const snapshot = this.read();
    const calls = snapshot.milesAiCalls || [];
    const spent = (match: (item: MilesAiCall) => boolean) => calls.filter(match).reduce((sum, item) => sum + item.cost, 0);
    if (!settings.capLive || settings.stopped) return false;
    if (spent((item) => item.eventId === call.eventId) + call.cost > settings.eventCap || spent((item) => item.month === call.month) + call.cost > settings.monthCap) return false;
    snapshot.milesAiCalls = [...calls, { ...call, inputTokens: 0, outputTokens: 0, status: "reserved" }];
    this.write(snapshot);
    return true;
  }

  async reserveMilesFreeCall(call: Pick<MilesAiCall, "id" | "eventId" | "month" | "inputTokens" | "outputTokens" | "createdAt">, limits: MilesFreeLimits) {
    const settings = await this.getMilesAiSettings();
    const snapshot = this.read();
    const calls = snapshot.milesAiCalls || [];
    const free = calls.filter((item) => item.id.startsWith("miles-free-"));
    const today = free.filter((item) => item.createdAt >= limits.daySince);
    const neurons = (item: Pick<MilesAiCall, "inputTokens" | "outputTokens">) => item.inputTokens * limits.neuronsPerInputToken + item.outputTokens * limits.neuronsPerOutputToken;
    if (settings.stopped) return false;
    if (free.filter((item) => item.eventId === call.eventId).length >= limits.eventCalls || today.length >= limits.dayCalls) return false;
    if (limits.dayNeurons && today.filter((item) => item.id.startsWith("miles-free-cf-")).reduce((sum, item) => sum + neurons(item), neurons(call)) > limits.dayNeurons) return false;
    snapshot.milesAiCalls = [...calls, { ...call, cost: 0, status: "reserved" }];
    this.write(snapshot);
    return true;
  }

  async claimMilesChat(chat: MilesChat, limits: MilesChatLimits) {
    const snapshot = this.read();
    const chats = snapshot.milesChats || [];
    const count = (match: (item: MilesChat) => boolean, since: string) => chats.filter((item) => item.createdAt >= since && match(item)).length;
    const mine = (item: MilesChat) => item.askerKey === chat.askerKey;
    if (count(mine, limits.minuteSince) >= limits.perMinute || count(mine, limits.daySince) >= limits.askerPerDay) return false;
    if (chat.addressKey && count((item) => item.addressKey === chat.addressKey, limits.daySince) >= limits.addressPerDay) return false;
    snapshot.milesChats = [...chats, chat];
    this.write(snapshot);
    return true;
  }

  async finishMilesChat(chat: Pick<MilesChat, "id" | "reply" | "outcome" | "model" | "ms">) {
    const snapshot = this.read();
    const found = (snapshot.milesChats || []).find((item) => item.id === chat.id);
    if (!found) return;
    Object.assign(found, chat);
    this.write(snapshot);
  }

  async listMilesChats(eventId: string, limit: number) {
    return (this.read().milesChats || []).filter((item) => item.eventId === eventId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async settleMilesAiCall(call: Pick<MilesAiCall, "id" | "cost" | "inputTokens" | "outputTokens" | "settledAt"> & { status: "done" | "failed" }) {
    const snapshot = this.read();
    const found = (snapshot.milesAiCalls || []).find((item) => item.id === call.id);
    if (!found) return;
    Object.assign(found, call);
    this.write(snapshot);
  }

  async milesAiSpend(scope: { eventId: string } | { month: string }) {
    const calls = (this.read().milesAiCalls || []).filter((item) => ("eventId" in scope ? item.eventId === scope.eventId : item.month === scope.month));
    return { cost: calls.reduce((sum, item) => sum + item.cost, 0), calls: calls.length };
  }

  async claimAttendeeReturn(id: string) {
    const snapshot = this.read();
    if ((snapshot.attendeeReturnClaims || []).includes(id)) return false;
    snapshot.attendeeReturnClaims = [...(snapshot.attendeeReturnClaims || []), id];
    this.write(snapshot);
    return true;
  }

  async claimMilesCapAlert(id: string) {
    const snapshot = this.read();
    if ((snapshot.milesCapAlerts || []).includes(id)) return false;
    snapshot.milesCapAlerts = [...(snapshot.milesCapAlerts || []), id];
    this.write(snapshot);
    return true;
  }

  async appendMilesClientMemory(memory: MilesClientMemory) {
    const snapshot = this.read();
    if ((snapshot.milesClientMemory || []).some((item) => item.id === memory.id)) return;
    snapshot.milesClientMemory = [...(snapshot.milesClientMemory || []), memory];
    this.write(snapshot);
  }

  async listMilesMemoryClientIds() {
    return Array.from(new Set((this.read().milesClientMemory || []).map((item) => item.clientId))).sort();
  }

  async deleteMilesClientMemory(clientId: string) {
    const snapshot = this.read();
    const all = snapshot.milesClientMemory || [];
    snapshot.milesClientMemory = all.filter((item) => item.clientId !== clientId);
    this.write(snapshot);
    return all.length - snapshot.milesClientMemory.length;
  }

  async listMilesClientMemory(clientId: string, limit: number) {
    return (this.read().milesClientMemory || []).filter((item) => item.clientId === clientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async listMilesApprovals() {
    return this.read().milesApprovals || [];
  }

  async setMilesApproval(approval: MilesTemplateApproval) {
    const snapshot = this.read();
    snapshot.milesApprovals = [...(snapshot.milesApprovals || []).filter((item) => item.id !== approval.id), approval];
    this.write(snapshot);
  }

  async claimMilesSend(send: Pick<MilesSend, "id" | "eventId" | "rung" | "createdAt">) {
    const snapshot = this.read();
    const sends = snapshot.milesSends || [];
    const before = sends.find((item) => item.id === send.id);
    if (before && (before.status !== "failed" || before.attempts >= MILES_SEND_TRIES)) return false;
    const claimed: MilesSend = { ...send, createdAt: before?.createdAt || send.createdAt, status: "claimed", attempts: (before?.attempts || 0) + 1, updatedAt: send.createdAt };
    snapshot.milesSends = [...sends.filter((item) => item.id !== send.id), claimed];
    this.write(snapshot);
    return true;
  }

  async settleMilesSend(send: Pick<MilesSend, "id" | "reason" | "updatedAt"> & { status: "sent" | "failed" }) {
    const snapshot = this.read();
    snapshot.milesSends = (snapshot.milesSends || []).map((item) => (item.id === send.id ? { ...item, status: send.status, reason: send.reason, updatedAt: send.updatedAt } : item));
    this.write(snapshot);
  }

  async listMilesSends(eventId: string) {
    return (this.read().milesSends || []).filter((item) => item.eventId === eventId);
  }

  async getMilesCheck() {
    return this.read().milesCheck;
  }

  async setMilesCheck(check: MilesCheck) {
    const snapshot = this.read();
    snapshot.milesCheck = check;
    this.write(snapshot);
  }

  async appendEmailEvent(event: V6EmailRuntimeEvent) {
    const snapshot = this.read();
    snapshot.emailEvents.push(event);
    this.write(snapshot);
    return event;
  }

  async appendRegistration(event: V6RegistrationRuntimeEvent) {
    const snapshot = this.read();
    snapshot.registrations.push(event);
    this.write(snapshot);
    return event;
  }


  async upsertAttendeeProfile(given: AttendeeProfile) {
    const profile = await withNetworkingGoalIntent(given);
    const snapshot = this.read();
    snapshot.attendeeProfiles = snapshot.attendeeProfiles.filter((item: AttendeeProfile) => !(item.eventId === profile.eventId && item.attendeeId === profile.attendeeId));
    snapshot.attendeeProfiles.push(profile);
    this.write(snapshot);
    return profile;
  }

  async getAttendeeProfile(eventId: string, attendeeId: string) {
    const snapshot = this.read();
    return snapshot.attendeeProfiles.find((item: AttendeeProfile) => item.eventId === eventId && item.attendeeId === attendeeId);
  }

  async getAttendeeProfileByEmailHash(eventId: string, emailHash: string) {
    const snapshot = this.read();
    return snapshot.attendeeProfiles.find((item: AttendeeProfile) => item.eventId === eventId && item.emailHash === emailHash);
  }

  async listAttendeeProfiles(eventId: string, limit = 100) {
    const snapshot = this.read();
    return snapshot.attendeeProfiles.filter((item: AttendeeProfile) => item.eventId === eventId && item.status === "active").sort((a: AttendeeProfile, b: AttendeeProfile) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).slice(0, limit);
  }

  async listAttendeeProfilesByEmailHash(emailHash: string) {
    return this.read().attendeeProfiles.filter((item: AttendeeProfile) => item.emailHash === emailHash);
  }

  async listAttendeeProfilesWithoutEmail(limit = 5000) {
    return this.read().attendeeProfiles.filter((item: AttendeeProfile) => !item.email && item.status === "active").slice(0, limit);
  }

  async upsertAttendeeSession(session: AttendeeSession) {
    const snapshot = this.read();
    snapshot.attendeeSessions = snapshot.attendeeSessions.filter((item: AttendeeSession) => !(item.eventId === session.eventId && item.sessionId === session.sessionId));
    snapshot.attendeeSessions.push(session);
    this.write(snapshot);
    return session;
  }

  async markAttendeeSeen(eventId: string, sessionId: string, at: string) {
    const snapshot = this.read();
    const session = snapshot.attendeeSessions.find((item: AttendeeSession) => item.eventId === eventId && item.sessionId === sessionId);
    if (!session || session.lastSeenAt) return;
    session.lastSeenAt = at;
    this.write(snapshot);
  }

  async getAttendeeSession(eventId: string, sessionId: string) {
    const snapshot = this.read();
    return snapshot.attendeeSessions.find((item: AttendeeSession) => item.eventId === eventId && item.sessionId === sessionId);
  }

  async listAttendeeSessions(eventId: string, limit = 500) {
    const snapshot = this.read();
    return snapshot.attendeeSessions
      .filter((item: AttendeeSession) => item.eventId === eventId)
      .sort((a: AttendeeSession, b: AttendeeSession) => String(b.lastSeenAt || b.issuedAt).localeCompare(String(a.lastSeenAt || a.issuedAt)))
      .slice(0, limit);
  }

  async upsertAttendeeAgendaIntent(intent: AttendeeAgendaIntent) {
    const snapshot = this.read();
    snapshot.attendeeAgendaIntents = snapshot.attendeeAgendaIntents.filter((item: AttendeeAgendaIntent) => !(item.eventId === intent.eventId && item.attendeeId === intent.attendeeId));
    snapshot.attendeeAgendaIntents.push(intent);
    this.write(snapshot);
    return intent;
  }

  async getAttendeeAgendaIntent(eventId: string, attendeeId: string) {
    const snapshot = this.read();
    return snapshot.attendeeAgendaIntents.find((item: AttendeeAgendaIntent) => item.eventId === eventId && item.attendeeId === attendeeId);
  }

  async appendSponsorLeadOptIn(optIn: SponsorLeadOptIn) {
    const snapshot = this.read();
    snapshot.sponsorLeadOptIns.push(optIn);
    this.write(snapshot);
    return optIn;
  }



  async upsertAttendeePermission(permission: AttendeePermission) {
    const snapshot = this.read();
    snapshot.attendeePermissions = snapshot.attendeePermissions.filter((item: AttendeePermission) => !(item.eventId === permission.eventId && item.attendeeId === permission.attendeeId && item.permissionKind === permission.permissionKind));
    snapshot.attendeePermissions.push(permission);
    this.write(snapshot);
    return permission;
  }

  async listAttendeePermissions(eventId: string, attendeeId: string) {
    const snapshot = this.read();
    return snapshot.attendeePermissions.filter((item: AttendeePermission) => item.eventId === eventId && item.attendeeId === attendeeId);
  }

  async appendRunOfShowEvent(event: V6RunOfShowRuntimeEvent) {
    const snapshot = this.read();
    snapshot.runOfShowEvents.push(event);
    this.write(snapshot);
    return event;
  }

  async appendShowTimerEvent(event: V6ShowTimerRuntimeEvent) {
    const snapshot = this.read();
    snapshot.showTimerEvents = [...(snapshot.showTimerEvents || []), event];
    this.write(snapshot);
    return event;
  }

  async listShowTimerEvents(eventId: string) {
    return (this.read().showTimerEvents || []).filter((item) => item.eventId === eventId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listRunOfShowEvents(eventId: string) {
    return this.read().runOfShowEvents.filter((item) => item.eventId === eventId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }



  async getEventBackupRoom(eventId: string, stageId: string) {
    return (this.read().eventBackupRooms || []).find((item: EventBackupRoomRecord) => item.eventId === eventId && item.stageId === stageId);
  }

  async setEventBackupRoom(record: EventBackupRoomRecord) {
    const snapshot = this.read();
    snapshot.eventBackupRooms = [...(snapshot.eventBackupRooms || []).filter((item: EventBackupRoomRecord) => !(item.eventId === record.eventId && item.stageId === record.stageId)), record];
    this.write(snapshot);
    return record;
  }

  async appendSupersededCode(record: SupersededCodeRecord) {
    const snapshot = this.read();
    snapshot.eventCodeHistory = [...(snapshot.eventCodeHistory || []).filter((item: SupersededCodeRecord) => item.id !== record.id), record];
    this.write(snapshot);
    return record;
  }

  // Newest first: a code reused and replaced twice should answer for the change that killed it last.
  async findSupersededCode(codeKey: string) {
    return [...(this.read().eventCodeHistory || [])]
      .sort((left: SupersededCodeRecord, right: SupersededCodeRecord) => right.replacedAt.localeCompare(left.replacedAt))
      .find((item: SupersededCodeRecord) => item.codeKey === codeKey);
  }

  async listSupersededCodes(eventId: string) {
    return (this.read().eventCodeHistory || [])
      .filter((item: SupersededCodeRecord) => item.eventId === eventId)
      .sort((left: SupersededCodeRecord, right: SupersededCodeRecord) => right.replacedAt.localeCompare(left.replacedAt));
  }

  async getStageStreamState(key: string) {
    const snapshot = this.read();
    return snapshot.stageStreamStates.find((state: StageStreamState) => `${state.eventId}:${state.stageId}` === key);
  }

  async setStageStreamState(key: string, state: StageStreamState) {
    const snapshot = this.read();
    snapshot.stageStreamStates = snapshot.stageStreamStates.filter((item: StageStreamState) => `${item.eventId}:${item.stageId}` !== key);
    snapshot.stageStreamStates.push(state);
    this.write(snapshot);
    return state;
  }

  async appendStageStreamEvent(event: StageStreamEvent) {
    const snapshot = this.read();
    snapshot.stageStreamEvents.push(event);
    this.write(snapshot);
    return event;
  }

  async listStageStreamEvents(eventId: string, stageId: string, limit: number) {
    return this.read().stageStreamEvents
      .filter((item: StageStreamEvent) => item.eventId === eventId && item.stageId === stageId)
      .sort((a: StageStreamEvent, b: StageStreamEvent) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.max(1, limit));
  }

  async appendLiveChatMessage(message: LiveChatMessage) {
    const snapshot = this.read();
    snapshot.liveChatMessages.push(message);
    this.write(snapshot);
    return message;
  }

  async listLiveChatMessages(eventId: string, roomKind: string, roomId: string, options?: { includeHidden?: boolean }) {
    const snapshot = this.read();
    // Archived rows (Clear chat) leave every view, crew included; hidden rows only leave the attendee view.
    return snapshot.liveChatMessages.filter((message: LiveChatMessage) => message.eventId === eventId && message.roomKind === roomKind && message.roomId === roomId && !message.archivedAt && (options?.includeHidden || message.moderationStatus !== "hidden"));
  }

  async listLiveChatMessagesSince(eventId: string, roomKind: string, roomId: string, since: string) {
    const sinceMs = Date.parse(since);
    const changedAt = (message: LiveChatMessage) => Math.max(Date.parse(message.createdAt) || 0, Date.parse(message.moderatedAt || "") || 0, Date.parse(message.archivedAt || "") || 0);
    return this.read().liveChatMessages
      .filter((message: LiveChatMessage) => message.eventId === eventId && message.roomKind === roomKind && message.roomId === roomId)
      .filter((message: LiveChatMessage) => !Number.isFinite(sinceMs) || changedAt(message) > sinceMs)
      .sort((a: LiveChatMessage, b: LiveChatMessage) => a.createdAt.localeCompare(b.createdAt));
  }

  async archiveLiveChatRoomMessages(input: { eventId: string; roomKind: string; roomId: string; archivedAt: string; archivedBy: string }) {
    const snapshot = this.read();
    let archived = 0;
    for (const message of snapshot.liveChatMessages as LiveChatMessage[]) {
      if (message.eventId !== input.eventId || message.roomKind !== input.roomKind || message.roomId !== input.roomId || message.archivedAt) continue;
      message.archivedAt = input.archivedAt;
      message.archivedBy = input.archivedBy;
      archived += 1;
    }
    if (archived) this.write(snapshot);
    return archived;
  }

  async getLiveChatRateState(key: string) {
    return (this.read().liveChatRateStates || []).find((item: LiveChatRateState) => item.key === key);
  }

  async setLiveChatRateState(state: LiveChatRateState) {
    const snapshot = this.read();
    snapshot.liveChatRateStates = (snapshot.liveChatRateStates || []).filter((item: LiveChatRateState) => item.key !== state.key);
    snapshot.liveChatRateStates.push(state);
    this.write(snapshot);
    return state;
  }

  async listRecentLiveChatMessages(eventId: string, limit: number) {
    const snapshot = this.read();
    // Newest first; same-millisecond posts keep insertion order (later insert = newer).
    return snapshot.liveChatMessages
      .map((message: LiveChatMessage, index: number) => ({ message, index }))
      .filter(({ message }) => message.eventId === eventId && !message.archivedAt)
      .sort((a, b) => b.message.createdAt.localeCompare(a.message.createdAt) || b.index - a.index)
      .slice(0, Math.max(1, limit))
      .map(({ message }) => message);
  }

  async updateLiveChatMessageModeration(input: { id: string; eventId: string; moderationStatus: LiveChatMessage["moderationStatus"]; moderatedBy: string; moderatedAt: string }) {
    const snapshot = this.read();
    const message = snapshot.liveChatMessages.find((item: LiveChatMessage) => item.id === input.id && item.eventId === input.eventId);
    if (!message) return undefined;
    message.moderationStatus = input.moderationStatus;
    message.moderatedBy = input.moderatedBy;
    message.moderatedAt = input.moderatedAt;
    this.write(snapshot);
    return { ...message };
  }

  async setLiveChatModerationState(state: LiveChatModerationState) {
    const snapshot = this.read();
    snapshot.liveChatModerationStates = snapshot.liveChatModerationStates.filter((item: LiveChatModerationState) => item.key !== state.key);
    snapshot.liveChatModerationStates.push(state);
    this.write(snapshot);
    return state;
  }

  async getLiveChatModerationState(key: string) {
    return this.read().liveChatModerationStates.find((item: LiveChatModerationState) => item.key === key);
  }

  async listLiveChatModerationStates(eventId: string) {
    return this.read().liveChatModerationStates.filter((item: LiveChatModerationState) => item.eventId === eventId);
  }

  async setAttendeeLiveCapability(key: string, capability: AttendeeLiveCapability) {
    const snapshot = this.read();
    snapshot.attendeeLiveCapabilities = snapshot.attendeeLiveCapabilities.filter((item: AttendeeLiveCapability) => `${item.eventId}:${item.roomKind}:${item.roomId}:${item.attendeeId}` !== key);
    snapshot.attendeeLiveCapabilities.push(capability);
    this.write(snapshot);
    return capability;
  }

  async getAttendeeLiveCapability(key: string) {
    const snapshot = this.read();
    return snapshot.attendeeLiveCapabilities.find((item: AttendeeLiveCapability) => `${item.eventId}:${item.roomKind}:${item.roomId}:${item.attendeeId}` === key);
  }

  async listAttendeeLiveCapabilities(eventId: string) {
    return this.read().attendeeLiveCapabilities.filter((item: AttendeeLiveCapability) => item.eventId === eventId);
  }

  async setAttendeeLiveControlState(key: string, state: AttendeeLiveControlState) {
    const snapshot = this.read();
    snapshot.attendeeLiveControlStates = snapshot.attendeeLiveControlStates.filter((item: AttendeeLiveControlState) => `${item.eventId}:${item.roomKind}:${item.roomId}` !== key);
    snapshot.attendeeLiveControlStates.push(state);
    this.write(snapshot);
    return state;
  }

  async getAttendeeLiveControlState(key: string) {
    const snapshot = this.read();
    return snapshot.attendeeLiveControlStates.find((item: AttendeeLiveControlState) => `${item.eventId}:${item.roomKind}:${item.roomId}` === key);
  }

  async upsertSpecialGuestProfile(profile: SpecialGuestProfile) {
    const snapshot = this.read();
    snapshot.specialGuestProfiles = snapshot.specialGuestProfiles.filter((item: SpecialGuestProfile) => !(item.eventId === profile.eventId && item.guestId === profile.guestId));
    snapshot.specialGuestProfiles.push(profile);
    this.write(snapshot);
    return profile;
  }

  async getSpecialGuestProfile(eventId: string, guestId: string) {
    return this.read().specialGuestProfiles.find((item: SpecialGuestProfile) => item.eventId === eventId && item.guestId === guestId);
  }

  async listSpecialGuestProfiles(eventId: string, role?: SpecialGuestRole) {
    return this.read().specialGuestProfiles.filter((item: SpecialGuestProfile) => item.eventId === eventId && (!role || item.role === role)).sort((a: SpecialGuestProfile, b: SpecialGuestProfile) => a.createdAt.localeCompare(b.createdAt));
  }

  async setEventGuestState(record: EventGuestStateRecord) {
    const snapshot = this.read();
    snapshot.eventGuestStates = snapshot.eventGuestStates.filter((item: EventGuestStateRecord) => item.key !== record.key);
    snapshot.eventGuestStates.push(record);
    this.write(snapshot);
    return record;
  }

  async getEventGuestState(key: string) {
    return this.read().eventGuestStates.find((item: EventGuestStateRecord) => item.key === key);
  }

  async listEventGuestStates(eventId: string, kind?: string) {
    return this.read().eventGuestStates.filter((item: EventGuestStateRecord) => item.eventId === eventId && (!kind || item.kind === kind));
  }

  async upsertContact(contact: ContactRecord) {
    const snapshot = this.read();
    snapshot.contacts = snapshot.contacts.filter((item) => item.email !== contact.email);
    snapshot.contacts.push(contact);
    this.write(snapshot);
    return contact;
  }

  async getContact(email: string) {
    return this.read().contacts.find((item) => item.email === email);
  }

  async listContacts() {
    return this.read().contacts.slice().sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  async upsertEventAsset(asset: EventAssetRecord) {
    const snapshot = this.read();
    snapshot.eventAssets = (snapshot.eventAssets || []).filter((item: EventAssetRecord) => item.id !== asset.id);
    snapshot.eventAssets.push(asset);
    this.write(snapshot);
    return asset;
  }

  async getEventAsset(id: string) {
    return (this.read().eventAssets || []).find((item: EventAssetRecord) => item.id === id);
  }

  async listEventAssets(eventId: string, includeArchived = false) {
    return (this.read().eventAssets || [])
      .filter((item: EventAssetRecord) => item.eventId === eventId && (includeArchived || !item.archivedAt))
      .sort((a: EventAssetRecord, b: EventAssetRecord) => b.createdAt.localeCompare(a.createdAt));
  }

  async listAllEventAssets(includeArchived = false) {
    return (this.read().eventAssets || [])
      .filter((item: EventAssetRecord) => includeArchived || !item.archivedAt)
      .sort((a: EventAssetRecord, b: EventAssetRecord) => b.createdAt.localeCompare(a.createdAt));
  }

  async upsertSupplier(supplier: SupplierRecord) {
    const snapshot = this.read();
    snapshot.suppliers = [...(snapshot.suppliers || []).filter((item: SupplierRecord) => item.id !== supplier.id), supplier];
    this.write(snapshot);
    return supplier;
  }

  async getSupplier(id: string) {
    return (this.read().suppliers || []).find((item: SupplierRecord) => item.id === id);
  }

  async listSuppliers(includeArchived = false) {
    return (this.read().suppliers || [])
      .filter((item: SupplierRecord) => includeArchived || !item.archivedAt)
      .sort((a: SupplierRecord, b: SupplierRecord) => b.createdAt.localeCompare(a.createdAt));
  }

  async upsertSupplierEventLink(link: SupplierEventLink) {
    const snapshot = this.read();
    // The same supplier on the same event is ONE attachment, matching the unique index in 0033.
    snapshot.supplierEventLinks = [...(snapshot.supplierEventLinks || []).filter((item: SupplierEventLink) => !(item.supplierId === link.supplierId && item.eventId === link.eventId)), link];
    this.write(snapshot);
    return link;
  }

  async deleteSupplierEventLink(supplierId: string, eventId: string) {
    const snapshot = this.read();
    snapshot.supplierEventLinks = (snapshot.supplierEventLinks || []).filter((item: SupplierEventLink) => !(item.supplierId === supplierId && item.eventId === eventId));
    this.write(snapshot);
  }

  async listSupplierEventLinks() {
    return (this.read().supplierEventLinks || []).slice().sort((a: SupplierEventLink, b: SupplierEventLink) => b.createdAt.localeCompare(a.createdAt));
  }

  async appendEmailSendLog(log: EmailSendLog & { sentBy?: string }) {
    const snapshot = this.read();
    snapshot.emailSendLogs = [...(snapshot.emailSendLogs || []).filter((item: EmailSendLog) => item.id !== log.id), log];
    this.write(snapshot);
    return log;
  }

  async listEmailSendLogs(eventId: string, limit = 200) {
    return (this.read().emailSendLogs || [])
      .filter((item: EmailSendLog) => item.eventId === eventId)
      .sort((a: EmailSendLog, b: EmailSendLog) => b.queuedAt.localeCompare(a.queuedAt))
      .slice(0, limit);
  }

  async listAllEmailSendLogs(limit = 500) {
    return (this.read().emailSendLogs || [])
      .slice()
      .sort((a: EmailSendLog, b: EmailSendLog) => b.queuedAt.localeCompare(a.queuedAt))
      .slice(0, limit);
  }

  async appendEmailGroupSend(send: EmailGroupSend) {
    const snapshot = this.read();
    snapshot.emailGroupSends = [...(snapshot.emailGroupSends || []).filter((item: EmailGroupSend) => item.id !== send.id), send];
    this.write(snapshot);
    return send;
  }

  async listEmailGroupSends(limit = 200) {
    return (this.read().emailGroupSends || [])
      .slice()
      .sort((a: EmailGroupSend, b: EmailGroupSend) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async listEmailUnsubscribes() {
    return (this.read().emailUnsubscribes || []).slice();
  }

  async getEmailUnsubscribe(email: string) {
    return (this.read().emailUnsubscribes || []).find((item: EmailUnsubscribeRecord) => item.email === email);
  }

  async upsertEmailUnsubscribe(record: EmailUnsubscribeRecord) {
    const snapshot = this.read();
    snapshot.emailUnsubscribes = [...(snapshot.emailUnsubscribes || []).filter((item: EmailUnsubscribeRecord) => item.email !== record.email), record];
    this.write(snapshot);
    return record;
  }

  async upsertEventTemplate(template: EventTemplateRecord) {
    const snapshot = this.read();
    snapshot.eventTemplates = [...(snapshot.eventTemplates || []).filter((item: EventTemplateRecord) => item.id !== template.id), template];
    this.write(snapshot);
    return template;
  }

  async getEventTemplate(id: string) {
    return (this.read().eventTemplates || []).find((item: EventTemplateRecord) => item.id === id);
  }

  async listEventTemplates() {
    return (this.read().eventTemplates || []).slice().sort((a: EventTemplateRecord, b: EventTemplateRecord) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async deleteEventTemplate(id: string) {
    const snapshot = this.read();
    snapshot.eventTemplates = (snapshot.eventTemplates || []).filter((item: EventTemplateRecord) => item.id !== id);
    this.write(snapshot);
  }

  async probeContactsArchiveColumn() {
    // The file store has no schema: the field is part of the record shape.
    return { ok: true as const };
  }

  async upsertSpeedNetworkingEntry(entry: SpeedNetworkingQueueEntry) {
    const snapshot = this.read();
    snapshot.speedNetworkingEntries = snapshot.speedNetworkingEntries.filter((item) => !(item.eventId === entry.eventId && item.attendeeId === entry.attendeeId));
    snapshot.speedNetworkingEntries.push(entry);
    this.write(snapshot);
    return entry;
  }

  async getSpeedNetworkingEntry(eventId: string, attendeeId: string) {
    return this.read().speedNetworkingEntries.find((item) => item.eventId === eventId && item.attendeeId === attendeeId);
  }

  async listSpeedNetworkingEntries(eventId: string) {
    return this.read().speedNetworkingEntries.filter((item) => item.eventId === eventId).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
  }

  async upsertSpeedNetworkingMatch(match: SpeedNetworkingMatchRecord) {
    const snapshot = this.read();
    snapshot.speedNetworkingMatches = snapshot.speedNetworkingMatches.filter((item) => item.id !== match.id);
    snapshot.speedNetworkingMatches.push(match);
    this.write(snapshot);
    return match;
  }

  async getSpeedNetworkingMatch(eventId: string, matchId: string) {
    return this.read().speedNetworkingMatches.find((item) => item.eventId === eventId && item.id === matchId);
  }

  async listSpeedNetworkingMatches(eventId: string) {
    return this.read().speedNetworkingMatches.filter((item) => item.eventId === eventId).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  }

  async upsertRuntimeEvent(event: RuntimeEventRecord) {
    const snapshot = this.read();
    snapshot.runtimeEvents = snapshot.runtimeEvents.filter((item) => item.id !== event.id);
    snapshot.runtimeEvents.push(event);
    this.write(snapshot);
    return event;
  }

  async getRuntimeEvent(idOrSlugOrJoinCode: string) {
    const key = idOrSlugOrJoinCode.trim().toLowerCase();
    if (!key) return undefined;
    return this.read().runtimeEvents.find((item) => item.id.toLowerCase() === key || item.slug.toLowerCase() === key || item.joinCode.toLowerCase() === key);
  }

  async listRuntimeEvents() {
    return this.read().runtimeEvents.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async upsertRuntimeClient(client: RuntimeClientRecord) {
    const snapshot = this.read();
    snapshot.runtimeClients = snapshot.runtimeClients.filter((item) => item.id !== client.id);
    snapshot.runtimeClients.push(client);
    this.write(snapshot);
    return client;
  }

  async listRuntimeClients() {
    return this.read().runtimeClients.slice().sort((a, b) => a.name.localeCompare(b.name));
  }

  async getAgencySettings(id: string) {
    return this.read().agencySettings.find((item) => item.id === id);
  }

  async setAgencySettings(settings: AgencySettingsRecord) {
    const snapshot = this.read();
    snapshot.agencySettings = snapshot.agencySettings.filter((item) => item.id !== settings.id);
    snapshot.agencySettings.push(settings);
    this.write(snapshot);
    return settings;
  }

  async getHouseDefaults(id: string) {
    return (this.read().houseDefaults || []).find((item: HouseDefaultsRecord) => item.id === id);
  }

  async setHouseDefaults(defaults: HouseDefaultsRecord) {
    const snapshot = this.read();
    snapshot.houseDefaults = [...(snapshot.houseDefaults || []).filter((item: HouseDefaultsRecord) => item.id !== defaults.id), defaults];
    this.write(snapshot);
    return defaults;
  }

  async upsertEventRequest(request: EventRequestRecord) {
    const snapshot = this.read();
    snapshot.eventRequests = [...(snapshot.eventRequests || []).filter((item: EventRequestRecord) => item.id !== request.id), request];
    this.write(snapshot);
    return request;
  }

  async getEventRequest(id: string) {
    return (this.read().eventRequests || []).find((item: EventRequestRecord) => item.id === id);
  }

  async getEventRequestByConfirmToken(token: string) {
    if (!token) return undefined;
    return (this.read().eventRequests || []).find((item: EventRequestRecord) => item.confirmToken === token);
  }

  async countEventRequestsSince(input: { since: string; requesterIpHash?: string; botCheck?: EventRequestBotCheck }) {
    return (this.read().eventRequests || []).filter((item: EventRequestRecord) =>
      item.createdAt >= input.since
      && (!input.requesterIpHash || item.requesterIpHash === input.requesterIpHash)
      && (!input.botCheck || item.botCheck === input.botCheck)).length;
  }

  async listEventRequests(limit = 500) {
    return (this.read().eventRequests || [])
      .slice()
      .sort((a: EventRequestRecord, b: EventRequestRecord) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async getHowItWorksPage(slug: HowItWorksAudience) {
    return (this.read().howItWorksPages || []).find((item: HowItWorksPageRecord) => item.slug === slug);
  }

  async listHowItWorksPages() {
    return (this.read().howItWorksPages || []).slice();
  }

  async setHowItWorksPage(page: HowItWorksPageRecord) {
    const snapshot = this.read();
    snapshot.howItWorksPages = [...(snapshot.howItWorksPages || []).filter((item: HowItWorksPageRecord) => item.slug !== page.slug), page];
    this.write(snapshot);
    return page;
  }

  async readSnapshot() {
    return cloneSnapshot(this.read());
  }
}
