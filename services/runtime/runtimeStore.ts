import type { AuditLog } from "@/types/core";
import type { V4AnalyticsEvent, V4RoomFallbackState, V4VideoProvider } from "@/types/v4";
import type { StageStreamEvent, StageStreamState } from "@/types/stageStream";
import type { EventBackupRoomRecord } from "@/types/backupRoom";
import type { SupersededCodeRecord } from "@/types/supersededCode";
import type { LiveChatMessage, LiveChatModerationState, LiveChatRateState } from "@/types/liveChat";
import type { AttendeeLiveCapability, AttendeeLiveControlState } from "@/types/attendeeLive";
import type { AttendeeProfile, ContactRecord } from "@/types/attendeeRegistration";
import type { EventAssetRecord } from "@/types/eventAssets";
import type { SupplierEventLink, SupplierRecord } from "@/types/suppliers";
import type { EmailGroupSend, EmailUnsubscribeRecord } from "@/types/emailAudience";
import type { EmailSendLog } from "@/types/emailProduction";
import type { EventTemplateRecord } from "@/types/eventTemplates";
import type { AttendeeAgendaIntent, AttendeePermission, AttendeeSession, SponsorLeadOptIn } from "@/types/attendeeSession";
import type { AgencySettingsRecord, RuntimeClientRecord, RuntimeEventRecord } from "@/types/runtimeEvent";
import type { HouseDefaultsRecord } from "@/types/houseDefaults";
import type { EventRequestBotCheck, EventRequestRecord } from "@/types/eventRequest";
import type { HowItWorksAudience, HowItWorksPageRecord } from "@/types/howItWorks";
import type { EventGuestStateRecord, SpecialGuestProfile, SpecialGuestRole } from "@/types/specialGuest";
import type { SpeedNetworkingMatchRecord, SpeedNetworkingQueueEntry } from "@/types/speedNetworking";
import type { MilesAiCall, MilesAiSettings, MilesChat, MilesChatLimits, MilesFreeLimits, MilesAlert, MilesAskOwner, MilesAskTopic, MilesAskerRole, MilesCheck, MilesClientMemory, MilesMessage, MilesPushKeys, MilesPushPhone, MilesSend, MilesSpend, MilesTemplateApproval } from "@/types/miles";

export interface V5AccessAttemptRuntimeEvent {
  id: string;
  status: "access_attempted" | "access_granted" | "access_denied" | "access_expired" | "access_revoked";
  accessKind: "attendee" | "crew" | "operator" | "owner" | "special_guest";
  eventId?: string;
  role?: string;
  route?: string;
  reason?: string;
  ipHash?: string;
  userAgentHash?: string;
  createdAt: string;
}

export interface V5FallbackRuntimeEvent {
  id: string;
  eventId: string;
  roomId: string;
  roomType: string;
  provider: V4VideoProvider;
  action: "auto_switch" | "manual_switch" | "rollback" | "health_check";
  actorRole?: string;
  reason?: string;
  createdAt: string;
}

export interface V6IncidentRuntimeEvent {
  id: string;
  eventId: string;
  title: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "monitoring" | "resolved";
  ownerRole: string;
  details: string;
  createdAt: string;
  /** "automatic" when the app logged it itself (a stream moved to a backup path); "manual" when a person did. Rows before migration 0007 read as manual. */
  source?: "manual" | "automatic";
  /** Who logged it, in words: "Owner", "Producer", a signed-in name. */
  reportedBy?: string;
  /** Last change of status (migration 0007). */
  updatedAt?: string;
  /** When it was marked resolved (migration 0007). */
  resolvedAt?: string;
}

export interface V6SupportRequestRuntimeEvent {
  id: string;
  eventId: string;
  attendeeId?: string;
  subject: string;
  status: "open" | "triaged" | "resolved";
  createdAt: string;
  /** Migration 0011. Rows before it read as "form" with nothing below set. "site_check": the form, marked as a test by its sender. */
  source?: "form" | "miles" | "site_check";
  askerRole?: MilesAskerRole;
  /** Who may read the answer back. Never shown on a screen. */
  askerKey?: string;
  askerName?: string;
  topic?: MilesAskTopic;
  message?: string;
  owner?: MilesAskOwner;
  ownerName?: string;
  replyBy?: string;
  reply?: string;
  repliedBy?: string;
  repliedAt?: string;
  /** The hand-off email to the owner did not go, so the screen says to tell them by hand. */
  emailNotSent?: boolean;
}

export interface V6EmailRuntimeEvent {
  id: string;
  eventId: string;
  templateKey: string;
  recipientSegment: string;
  status: "queued" | "sent" | "blocked" | "failed";
  providerMessageId?: string;
  reason?: string;
  createdAt: string;
}

export interface V6RegistrationRuntimeEvent {
  id: string;
  eventId: string;
  attendeeEmailHash: string;
  status: "submitted" | "confirmed" | "cancelled";
  displayName?: string;
  company?: string;
  title?: string;
  personalWebsite?: string;
  socialLinks?: string[];
  reasonForAttending?: string;
  interestingFact?: string;
  createdAt: string;
}

export interface V6RunOfShowRuntimeEvent {
  id: string;
  eventId: string;
  segmentId: string;
  action: "mark_ready" | "mark_live" | "mark_complete" | "skip" | "delay" | "note";
  actorRole: string;
  createdAt: string;
}

/** One crew press on the show clock (migration 0010). The clock is a replay of these, oldest first. */
export interface V6ShowTimerRuntimeEvent {
  id: string;
  eventId: string;
  segmentId: string;
  action: "start" | "pause" | "resume" | "advance";
  reason: string;
  actorRole: string;
  createdAt: string;
}

export interface V6RuntimeSnapshot {
  auditLogs: AuditLog[];
  accessAttempts: V5AccessAttemptRuntimeEvent[];
  analyticsEvents: V4AnalyticsEvent[];
  fallbackEvents: V5FallbackRuntimeEvent[];
  fallbackStates: V4RoomFallbackState[];
  incidentEvents: V6IncidentRuntimeEvent[];
  supportRequests: V6SupportRequestRuntimeEvent[];
  emailEvents: V6EmailRuntimeEvent[];
  registrations: V6RegistrationRuntimeEvent[];
  attendeeProfiles: AttendeeProfile[];
  attendeeSessions: AttendeeSession[];
  attendeeAgendaIntents: AttendeeAgendaIntent[];
  sponsorLeadOptIns: SponsorLeadOptIn[];
  attendeePermissions: AttendeePermission[];
  runOfShowEvents: V6RunOfShowRuntimeEvent[];
  /** Optional: snapshots written before the show clock existed leave it out. */
  showTimerEvents?: V6ShowTimerRuntimeEvent[];
  /** Miles (migration 0011): file store only; the D1 diagnostic export leaves them out on purpose. */
  milesMessages?: MilesMessage[];
  milesPhones?: MilesPushPhone[];
  milesAlerts?: MilesAlert[];
  milesPushKeys?: MilesPushKeys;
  milesAiSettings?: MilesAiSettings;
  milesAiCalls?: MilesAiCall[];
  milesCapAlerts?: string[];
  attendeeReturnClaims?: string[];
  milesClientMemory?: MilesClientMemory[];
  milesApprovals?: MilesTemplateApproval[];
  milesChats?: MilesChat[];
  milesSends?: MilesSend[];
  milesCheck?: MilesCheck;
  stageStreamStates: StageStreamState[];
  eventBackupRooms: EventBackupRoomRecord[];
  eventCodeHistory: SupersededCodeRecord[];
  stageStreamEvents: StageStreamEvent[];
  liveChatMessages: LiveChatMessage[];
  liveChatModerationStates: LiveChatModerationState[];
  liveChatRateStates: LiveChatRateState[];
  attendeeLiveCapabilities: AttendeeLiveCapability[];
  attendeeLiveControlStates: AttendeeLiveControlState[];
  specialGuestProfiles: SpecialGuestProfile[];
  eventGuestStates: EventGuestStateRecord[];
  speedNetworkingEntries: SpeedNetworkingQueueEntry[];
  speedNetworkingMatches: SpeedNetworkingMatchRecord[];
  contacts: ContactRecord[];
  eventAssets: EventAssetRecord[];
  suppliers: SupplierRecord[];
  supplierEventLinks: SupplierEventLink[];
  emailSendLogs: EmailSendLog[];
  emailGroupSends: EmailGroupSend[];
  emailUnsubscribes: EmailUnsubscribeRecord[];
  eventTemplates: EventTemplateRecord[];
  runtimeEvents: RuntimeEventRecord[];
  runtimeClients: RuntimeClientRecord[];
  agencySettings: AgencySettingsRecord[];
  houseDefaults: HouseDefaultsRecord[];
  eventRequests: EventRequestRecord[];
  howItWorksPages: HowItWorksPageRecord[];
}

export type RuntimeStoreKind = "d1" | "file";

/** One email is tried this many times, then left as failed. */
export const MILES_SEND_TRIES = 3;

export interface RuntimeStore {
  /** Explicit, because class names are minified in the Worker bundle and cannot identify the store. */
  readonly kind: RuntimeStoreKind;
  appendAuditLog(log: AuditLog): Promise<AuditLog>;
  appendAccessAttempt(event: V5AccessAttemptRuntimeEvent): Promise<V5AccessAttemptRuntimeEvent>;
  appendAnalyticsEvent(event: V4AnalyticsEvent): Promise<V4AnalyticsEvent>;
  appendFallbackEvent(event: V5FallbackRuntimeEvent): Promise<V5FallbackRuntimeEvent>;
  getFallbackState(key: string): Promise<V4RoomFallbackState | undefined>;
  setFallbackState(key: string, state: V4RoomFallbackState): Promise<V4RoomFallbackState>;
  appendIncident(event: V6IncidentRuntimeEvent): Promise<V6IncidentRuntimeEvent>;
  /** One event's incident log, newest first (migration 0007 adds source, reporter and resolution). */
  listIncidents(eventId: string): Promise<V6IncidentRuntimeEvent[]>;
  /** Open or resolve one incident of one event; undefined when no such incident exists on that event. */
  updateIncidentStatus(input: { id: string; eventId: string; status: V6IncidentRuntimeEvent["status"]; updatedAt: string }): Promise<V6IncidentRuntimeEvent | undefined>;
  appendSupportRequest(event: V6SupportRequestRuntimeEvent): Promise<V6SupportRequestRuntimeEvent>;
  /** One event's help tickets, newest first. */
  listSupportRequests(eventId: string): Promise<V6SupportRequestRuntimeEvent[]>;
  markSupportRequestEmailNotSent(input: { id: string; eventId: string }): Promise<void>;
  /** Answer a ticket of one event; undefined when that event has no such ticket. */
  answerSupportRequest(input: { id: string; eventId: string; reply: string; repliedBy: string; repliedAt: string }): Promise<V6SupportRequestRuntimeEvent | undefined>;
  // Miles (migration 0011): the message log, the phones that take show alerts, and each alert's timing.
  appendMilesMessage(message: MilesMessage): Promise<MilesMessage>;
  /** Newest first, capped. */
  listMilesMessages(eventId: string, limit: number): Promise<MilesMessage[]>;
  /** How many messages one asker, on one event, has caused since `since`. */
  countMilesMessagesSince(input: { eventId: string; askerKey: string; since: string }): Promise<number>;
  upsertMilesPhone(phone: MilesPushPhone): Promise<MilesPushPhone>;
  listMilesPhones(): Promise<MilesPushPhone[]>;
  setMilesAlert(alert: MilesAlert): Promise<MilesAlert>;
  /** Stamp the first time a phone showed the alert; later stamps change nothing. False when there is no such alert. */
  markMilesAlertShown(id: string, shownAt: string): Promise<boolean>;
  listMilesAlerts(limit: number): Promise<MilesAlert[]>;
  getMilesPushKeys(): Promise<MilesPushKeys | undefined>;
  /** The first writer wins; everyone gets the stored pair back. */
  createMilesPushKeys(keys: MilesPushKeys): Promise<MilesPushKeys>;
  // Miles's cost ledger, cap, kill switch and client memory (migration 0012).
  /** Undefined when the row is missing: the caller treats that as off. */
  getMilesAiSettings(): Promise<MilesAiSettings | undefined>;
  /** The kill switch, and the only thing about the settings any code can change. */
  setMilesAiStopped(input: { stopped: boolean; changedBy: string; changedAt: string }): Promise<void>;
  /** Write the reservation only if the cap is live, nobody pressed stop, and BOTH caps still hold it. One step, so two calls at once cannot both take the last dollar. */
  reserveMilesAiCall(call: Pick<MilesAiCall, "id" | "eventId" | "month" | "cost" | "createdAt">): Promise<boolean>;
  /** A free model call: a $0 ledger row, written only if nobody pressed stop and the event's and the day's limits still hold it. One step. */
  reserveMilesFreeCall(call: Pick<MilesAiCall, "id" | "eventId" | "month" | "inputTokens" | "outputTokens" | "createdAt">, limits: MilesFreeLimits): Promise<boolean>;
  settleMilesAiCall(call: Pick<MilesAiCall, "id" | "cost" | "inputTokens" | "outputTokens" | "settledAt"> & { status: "done" | "failed" }): Promise<void>;
  milesAiSpend(scope: { eventId: string } | { month: string }): Promise<MilesSpend>;
  /** True the first time only. */
  claimMilesCapAlert(id: string, createdAt: string): Promise<boolean>;
  /** A return link is used once. True the first time only, in one step. */
  claimAttendeeReturn(id: string, createdAt: string): Promise<boolean>;
  /** The same id twice is one memory. */
  appendMilesClientMemory(memory: MilesClientMemory): Promise<void>;
  /** Every client id that has a note. */
  listMilesMemoryClientIds(): Promise<string[]>;
  /** Delete one client's notes and nobody else's. How many went. */
  deleteMilesClientMemory(clientId: string): Promise<number>;
  /** One client's rows, newest first. */
  listMilesClientMemory(clientId: string, limit: number): Promise<MilesClientMemory[]>;
  // Miles's typed chat (migration 0014).
  /** Write the question only if this asker and this address are under their limits. False: over a limit, nothing written. */
  claimMilesChat(chat: MilesChat, limits: MilesChatLimits): Promise<boolean>;
  finishMilesChat(chat: Pick<MilesChat, "id" | "reply" | "outcome" | "model" | "ms">): Promise<void>;
  /** One event's questions, newest first. */
  listMilesChats(eventId: string, limit: number): Promise<MilesChat[]>;
  // Miles's reminders and morning report (migration 0013).
  listMilesApprovals(): Promise<MilesTemplateApproval[]>;
  setMilesApproval(approval: MilesTemplateApproval): Promise<void>;
  /** True when this caller may send it: nobody has yet, or the last try failed and tries are left. One step. */
  claimMilesSend(send: Pick<MilesSend, "id" | "eventId" | "rung" | "createdAt">): Promise<boolean>;
  settleMilesSend(send: Pick<MilesSend, "id" | "reason" | "updatedAt"> & { status: "sent" | "failed" }): Promise<void>;
  listMilesSends(eventId: string): Promise<MilesSend[]>;
  getMilesCheck(): Promise<MilesCheck | undefined>;
  setMilesCheck(check: MilesCheck): Promise<void>;
  appendEmailEvent(event: V6EmailRuntimeEvent): Promise<V6EmailRuntimeEvent>;
  appendRegistration(event: V6RegistrationRuntimeEvent): Promise<V6RegistrationRuntimeEvent>;
  upsertAttendeeProfile(profile: AttendeeProfile): Promise<AttendeeProfile>;
  getAttendeeProfile(eventId: string, attendeeId: string): Promise<AttendeeProfile | undefined>;
  getAttendeeProfileByEmailHash(eventId: string, emailHash: string): Promise<AttendeeProfile | undefined>;
  listAttendeeProfiles(eventId: string, limit?: number): Promise<AttendeeProfile[]>;
  /** The same person at ANY event (rows share the email hash) — the heal path for rows registered before the raw email was kept. */
  listAttendeeProfilesByEmailHash(emailHash: string): Promise<AttendeeProfile[]>;
  /** Rows registered before 16 Sep 2026: email null, only the hash. The People page lists them grouped by hash. */
  listAttendeeProfilesWithoutEmail(limit?: number): Promise<AttendeeProfile[]>;
  // Contacts across events (migration 0029), keyed by lowercased email.
  upsertContact(contact: ContactRecord): Promise<ContactRecord>;
  getContact(email: string): Promise<ContactRecord | undefined>;
  listContacts(): Promise<ContactRecord[]>;
  /** Reads contacts.archived_at alone (migration 0030). Throws when the column is missing, so the health probe names it. */
  probeContactsArchiveColumn(): Promise<{ ok: true }>;
  // Event assets (migration 0031): a real file in the R2 bucket, or a pasted link.
  upsertEventAsset(asset: EventAssetRecord): Promise<EventAssetRecord>;
  getEventAsset(id: string): Promise<EventAssetRecord | undefined>;
  listEventAssets(eventId: string, includeArchived?: boolean): Promise<EventAssetRecord[]>;
  listAllEventAssets(includeArchived?: boolean): Promise<EventAssetRecord[]>;
  // Contractors and vendors (migration 0033): one table, `kind` tells them apart. Suppliers are
  // global; supplier_event_links is which events each one is on.
  upsertSupplier(supplier: SupplierRecord): Promise<SupplierRecord>;
  getSupplier(id: string): Promise<SupplierRecord | undefined>;
  listSuppliers(includeArchived?: boolean): Promise<SupplierRecord[]>;
  upsertSupplierEventLink(link: SupplierEventLink): Promise<SupplierEventLink>;
  deleteSupplierEventLink(supplierId: string, eventId: string): Promise<void>;
  listSupplierEventLinks(): Promise<SupplierEventLink[]>;
  // The email send log (migration 0032): one row per message the app actually sent.
  appendEmailSendLog(log: EmailSendLog & { sentBy?: string }): Promise<EmailSendLog>;
  listEmailSendLogs(eventId: string, limit?: number): Promise<Array<EmailSendLog & { sentBy?: string }>>;
  listAllEmailSendLogs(limit?: number): Promise<Array<EmailSendLog & { sentBy?: string }>>;
  // Group email (migration 0044): the summary row per group send, and West Peek's unsubscribe list.
  appendEmailGroupSend(send: EmailGroupSend): Promise<EmailGroupSend>;
  listEmailGroupSends(limit?: number): Promise<EmailGroupSend[]>;
  /** The whole business's list, not one event's: every address ever unsubscribed, resubscribes included. */
  listEmailUnsubscribes(): Promise<EmailUnsubscribeRecord[]>;
  getEmailUnsubscribe(email: string): Promise<EmailUnsubscribeRecord | undefined>;
  upsertEmailUnsubscribe(record: EmailUnsubscribeRecord): Promise<EmailUnsubscribeRecord>;
  // Event templates (migration 0033): a starting point for an event, saved from a real one.
  upsertEventTemplate(template: EventTemplateRecord): Promise<EventTemplateRecord>;
  getEventTemplate(id: string): Promise<EventTemplateRecord | undefined>;
  listEventTemplates(): Promise<EventTemplateRecord[]>;
  deleteEventTemplate(id: string): Promise<void>;
  upsertAttendeeSession(session: AttendeeSession): Promise<AttendeeSession>;
  getAttendeeSession(eventId: string, sessionId: string): Promise<AttendeeSession | undefined>;
  /** Sets lastSeenAt on a session that has none. Changes nothing else, and never an earlier time. */
  markAttendeeSeen(eventId: string, sessionId: string, at: string): Promise<void>;
  /** Every session of an event, newest heartbeat first: the Diagnose panel's one read for the roster. */
  listAttendeeSessions(eventId: string, limit?: number): Promise<AttendeeSession[]>;
  upsertAttendeeAgendaIntent(intent: AttendeeAgendaIntent): Promise<AttendeeAgendaIntent>;
  getAttendeeAgendaIntent(eventId: string, attendeeId: string): Promise<AttendeeAgendaIntent | undefined>;
  appendSponsorLeadOptIn(optIn: SponsorLeadOptIn): Promise<SponsorLeadOptIn>;
  upsertAttendeePermission(permission: AttendeePermission): Promise<AttendeePermission>;
  listAttendeePermissions(eventId: string, attendeeId: string): Promise<AttendeePermission[]>;
  appendRunOfShowEvent(event: V6RunOfShowRuntimeEvent): Promise<V6RunOfShowRuntimeEvent>;
  /** Every producer mark on one event's run of show, oldest first: the input to services/run-of-show/showProgress.ts. */
  listRunOfShowEvents(eventId: string): Promise<V6RunOfShowRuntimeEvent[]>;
  appendShowTimerEvent(event: V6ShowTimerRuntimeEvent): Promise<V6ShowTimerRuntimeEvent>;
  /** Every press on one event's show clock, oldest first: the input to services/run-of-show/showTimer.ts. */
  listShowTimerEvents(eventId: string): Promise<V6ShowTimerRuntimeEvent[]>;
  /**
   * The Zoom meeting and Meet room a person typed in for this event (migration 0045). Kept apart
   * from the stage state on purpose: "Reset primary" rebuilds that row from defaults, and a meeting
   * the crew entered mid-show must survive it.
   */
  getEventBackupRoom(eventId: string, stageId: string): Promise<EventBackupRoomRecord | undefined>;
  setEventBackupRoom(record: EventBackupRoomRecord): Promise<EventBackupRoomRecord>;
  /**
   * What a code used to be (migration 0046). Written whenever any of the six codes is replaced, so
   * an old link can be answered with the truth instead of "that code did not match an event".
   * `findSupersededCode` matches on the flattened key, which is why a phone's capitals and spaces
   * still find the row; the caller decides whether the window has closed and whether the field is
   * an invitation to honour or a credential to refuse.
   */
  appendSupersededCode(record: SupersededCodeRecord): Promise<SupersededCodeRecord>;
  findSupersededCode(codeKey: string): Promise<SupersededCodeRecord | undefined>;
  listSupersededCodes(eventId: string): Promise<SupersededCodeRecord[]>;
  getStageStreamState(key: string): Promise<StageStreamState | undefined>;
  setStageStreamState(key: string, state: StageStreamState): Promise<StageStreamState>;
  appendStageStreamEvent(event: StageStreamEvent): Promise<StageStreamEvent>;
  /** Newest first, this event and stage only, capped: the fallback event log on the testing console. */
  listStageStreamEvents(eventId: string, stageId: string, limit: number): Promise<StageStreamEvent[]>;
  appendLiveChatMessage(message: LiveChatMessage): Promise<LiveChatMessage>;
  /** Attendee listing by default (hidden messages excluded); crew surfaces pass includeHidden. */
  listLiveChatMessages(eventId: string, roomKind: string, roomId: string, options?: { includeHidden?: boolean }): Promise<LiveChatMessage[]>;
  /** Newest first, every room of the event, hidden included: the crew moderation queue. */
  listRecentLiveChatMessages(eventId: string, limit: number): Promise<LiveChatMessage[]>;
  updateLiveChatMessageModeration(input: { id: string; eventId: string; moderationStatus: LiveChatMessage["moderationStatus"]; moderatedBy: string; moderatedAt: string }): Promise<LiveChatMessage | undefined>;
  /**
   * Delta poll: every row of the room created OR moderated OR archived since `since`, hidden and
   * archived included, so the caller can turn a hide or a clear into a removal for open pages.
   */
  listLiveChatMessagesSince(eventId: string, roomKind: string, roomId: string, since: string): Promise<LiveChatMessage[]>;
  /** Crew "Clear chat": archive every visible row of the room. Returns how many were archived. */
  archiveLiveChatRoomMessages(input: { eventId: string; roomKind: string; roomId: string; archivedAt: string; archivedBy: string }): Promise<number>;
  /** Per-person chat flood-guard row, keyed event:attendee. */
  getLiveChatRateState(key: string): Promise<LiveChatRateState | undefined>;
  setLiveChatRateState(state: LiveChatRateState): Promise<LiveChatRateState>;
  setLiveChatModerationState(state: LiveChatModerationState): Promise<LiveChatModerationState>;
  getLiveChatModerationState(key: string): Promise<LiveChatModerationState | undefined>;
  listLiveChatModerationStates(eventId: string): Promise<LiveChatModerationState[]>;
  setAttendeeLiveCapability(key: string, capability: AttendeeLiveCapability): Promise<AttendeeLiveCapability>;
  getAttendeeLiveCapability(key: string): Promise<AttendeeLiveCapability | undefined>;
  /** Every capability row of the event (all rooms): the roster's live status and the pending-request queue. */
  listAttendeeLiveCapabilities(eventId: string): Promise<AttendeeLiveCapability[]>;
  setAttendeeLiveControlState(key: string, state: AttendeeLiveControlState): Promise<AttendeeLiveControlState>;
  getAttendeeLiveControlState(key: string): Promise<AttendeeLiveControlState | undefined>;
  // Special guests (migration 0026): identity from the role code, and event-scoped guest state.
  upsertSpecialGuestProfile(profile: SpecialGuestProfile): Promise<SpecialGuestProfile>;
  getSpecialGuestProfile(eventId: string, guestId: string): Promise<SpecialGuestProfile | undefined>;
  listSpecialGuestProfiles(eventId: string, role?: SpecialGuestRole): Promise<SpecialGuestProfile[]>;
  setEventGuestState(record: EventGuestStateRecord): Promise<EventGuestStateRecord>;
  getEventGuestState(key: string): Promise<EventGuestStateRecord | undefined>;
  listEventGuestStates(eventId: string, kind?: string): Promise<EventGuestStateRecord[]>;
  // Speed networking (migration 0027): the queue and the 1:1 matches.
  upsertSpeedNetworkingEntry(entry: SpeedNetworkingQueueEntry): Promise<SpeedNetworkingQueueEntry>;
  getSpeedNetworkingEntry(eventId: string, attendeeId: string): Promise<SpeedNetworkingQueueEntry | undefined>;
  listSpeedNetworkingEntries(eventId: string): Promise<SpeedNetworkingQueueEntry[]>;
  upsertSpeedNetworkingMatch(match: SpeedNetworkingMatchRecord): Promise<SpeedNetworkingMatchRecord>;
  getSpeedNetworkingMatch(eventId: string, matchId: string): Promise<SpeedNetworkingMatchRecord | undefined>;
  /** Every match of the event (newest first): the active ones and the pair history behind no-repeat. */
  listSpeedNetworkingMatches(eventId: string): Promise<SpeedNetworkingMatchRecord[]>;
  readSnapshot(): Promise<V6RuntimeSnapshot>;
  // Runtime-created events, clients, and agency settings (migration 0024).
  upsertRuntimeEvent(event: RuntimeEventRecord): Promise<RuntimeEventRecord>;
  getRuntimeEvent(idOrSlugOrJoinCode: string): Promise<RuntimeEventRecord | undefined>;
  listRuntimeEvents(): Promise<RuntimeEventRecord[]>;
  upsertRuntimeClient(client: RuntimeClientRecord): Promise<RuntimeClientRecord>;
  listRuntimeClients(): Promise<RuntimeClientRecord[]>;
  getAgencySettings(id: string): Promise<AgencySettingsRecord | undefined>;
  setAgencySettings(settings: AgencySettingsRecord): Promise<AgencySettingsRecord>;
  // The house defaults (migration 0043): what a new event, an email and the capacity readout start
  // from. A sibling row to agency settings, not a wider one — see types/houseDefaults.ts.
  getHouseDefaults(id: string): Promise<HouseDefaultsRecord | undefined>;
  setHouseDefaults(defaults: HouseDefaultsRecord): Promise<HouseDefaultsRecord>;
  // Event requests (migration 0036): the /request-event row, from arrival to paid.
  upsertEventRequest(request: EventRequestRecord): Promise<EventRequestRecord>;
  getEventRequest(id: string): Promise<EventRequestRecord | undefined>;
  /** The client's own link resolves by token alone; it carries no id a visitor could edit. */
  getEventRequestByConfirmToken(token: string): Promise<EventRequestRecord | undefined>;
  listEventRequests(limit?: number): Promise<EventRequestRecord[]>;
  /** Requests created since `since` (ISO), optionally from one address hash or one bot-check lane: the public form's daily caps. Throws when it cannot count. */
  countEventRequestsSince(input: { since: string; requesterIpHash?: string; botCheck?: EventRequestBotCheck }): Promise<number>;
  // The five instruction pages (migration 0036), edited from the workspace, linked from every email.
  getHowItWorksPage(slug: HowItWorksAudience): Promise<HowItWorksPageRecord | undefined>;
  listHowItWorksPages(): Promise<HowItWorksPageRecord[]>;
  setHowItWorksPage(page: HowItWorksPageRecord): Promise<HowItWorksPageRecord>;
}

export function emptyRuntimeSnapshot(): V6RuntimeSnapshot {
  return {
    auditLogs: [],
    accessAttempts: [],
    analyticsEvents: [],
    fallbackEvents: [],
    fallbackStates: [],
    incidentEvents: [],
    supportRequests: [],
    emailEvents: [],
    registrations: [],
    attendeeProfiles: [],
    attendeeSessions: [],
    attendeeAgendaIntents: [],
    sponsorLeadOptIns: [],
    attendeePermissions: [],
    runOfShowEvents: [],
    stageStreamStates: [],
    eventBackupRooms: [],
    eventCodeHistory: [],
    stageStreamEvents: [],
    liveChatMessages: [],
    liveChatRateStates: [],
    liveChatModerationStates: [],
    attendeeLiveCapabilities: [],
    attendeeLiveControlStates: [],
    specialGuestProfiles: [],
    eventGuestStates: [],
    speedNetworkingEntries: [],
    speedNetworkingMatches: [],
    contacts: [],
    eventAssets: [],
    suppliers: [],
    supplierEventLinks: [],
    emailSendLogs: [],
    emailGroupSends: [],
    emailUnsubscribes: [],
    eventTemplates: [],
    runtimeEvents: [],
    runtimeClients: [],
    agencySettings: [],
    houseDefaults: [],
    eventRequests: [],
    howItWorksPages: [],
  };
}
