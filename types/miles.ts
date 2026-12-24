/**
 * Miles, West Peek's AI producer (phase 3: the button concierge). No model is called anywhere:
 * every reply is built by code from the event's own rows.
 */
export type MilesButton = "start_time" | "join" | "package" | "person";
export type MilesAskerRole = "visitor" | "attendee" | "vip" | "sponsor" | "client" | "speaker" | "crew";
/** The page the concierge sits on; it decides which identity counts, never what the identity may see. */
export type MilesSurface = "venue" | "sponsor" | "client" | "speaker" | "crew";
export type MilesAskOwner = "scooter" | "sequoia" | "host";
export type MilesAskTopic = "question" | "broken" | "legal";

export interface MilesMessage {
  id: string;
  eventId: string;
  clientSlug: string;
  askerRole: MilesAskerRole;
  askerKey: string;
  button: MilesButton;
  /** What the asker typed for the person; Miles never reads meaning into it. */
  note?: string;
  reply: string;
  ticketId?: string;
  createdAt: string;
}

/** An ask as its own asker sees it: who has it, by when, and the answer. */
export interface MilesAskView {
  id: string;
  message: string;
  ownerName: string;
  replyByLabel: string;
  answered: boolean;
  reply?: string;
  repliedBy?: string;
}

export interface MilesPushPhone {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  addedBy: string;
  createdAt: string;
  disabledAt?: string;
}

export interface MilesAlert {
  id: string;
  eventId: string;
  kind: "client_ask" | "outage" | "test";
  title: string;
  body: string;
  url: string;
  ticketId?: string;
  /** How many phones it was sent to, and how many push services took it. */
  phones: number;
  accepted: number;
  lastError?: string;
  createdAt: string;
  sentAt?: string;
  shownAt?: string;
}

export interface MilesPushKeys {
  publicKey: string;
  privateJwk: string;
  createdAt: string;
}

/** The signed package a sponsor is read back, typed in by the producer from the signed terms. */
export interface SponsorPackageState {
  text: string;
  updatedBy: string;
  updatedAt: string;
}

/** Migration 0012. Money is whole microdollars: 1,000,000 is one dollar. */
/** One typed question to Miles (migration 0014) and what came of it. */
export interface MilesChat {
  id: string;
  eventId: string;
  askerRole: MilesAskerRole;
  askerKey: string;
  /** Salted hash of the network address; "" when there is none. */
  addressKey: string;
  question: string;
  reply: string;
  outcome: "pending" | "answered" | "partial" | "handoff" | "offtopic" | "stopped";
  model: string;
  ms: number;
  createdAt: string;
}

/** How many typed questions one person, and one address, may ask. Counted in the same step that writes the row. */
export interface MilesChatLimits {
  minuteSince: string;
  perMinute: number;
  daySince: string;
  askerPerDay: number;
  addressPerDay: number;
}

/** The ceiling on free model calls: this event's, today's, and (Workers AI) today's neurons. */
export interface MilesFreeLimits {
  eventCalls: number;
  daySince: string;
  dayCalls: number;
  /** 0 means this lane has no neuron count. */
  dayNeurons: number;
  neuronsPerInputToken: number;
  neuronsPerOutputToken: number;
}

export interface MilesAiSettings {
  /** False: the cap in force is $0 and no call can happen. Only a migration can make it true. */
  capLive: boolean;
  eventCap: number;
  monthCap: number;
  /** The kill switch. */
  stopped: boolean;
  changedBy?: string;
  changedAt?: string;
}

export interface MilesAiCall {
  id: string;
  eventId: string;
  /** Calendar month in UTC, "2026-12". */
  month: string;
  /** The most it could cost while reserved; what it did cost once done. */
  cost: number;
  inputTokens: number;
  outputTokens: number;
  status: "reserved" | "done" | "failed";
  createdAt: string;
  settledAt?: string;
}

export interface MilesSpend {
  cost: number;
  calls: number;
}

/** Something a client asked a person for, kept under that client's id. */
export interface MilesClientMemory {
  id: string;
  clientId: string;
  eventId: string;
  eventName: string;
  asked: string;
  createdAt: string;
}

/** Migration 0013. The four reminder wordings, and the morning report's. */
export type MilesTemplateId = "speaker_tech_check" | "speaker_call" | "sponsor_package" | "attendee_start" | "morning_report";

/** A partner's yes on one wording. It holds only while the words still hash to textHash. */
export interface MilesTemplateApproval {
  id: MilesTemplateId;
  textHash: string;
  approved: boolean;
  changedBy: string;
  changedAt: string;
}

export interface MilesSend {
  id: string;
  eventId: string;
  rung: string;
  status: "claimed" | "sent" | "failed";
  attempts: number;
  reason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MilesCheck {
  ranAt: string;
  sent: number;
  failed: number;
  note: string;
}

/** The event's own switch (event_guest_states, kind miles_reminders). No row is off. */
export interface MilesRemindersState {
  on: boolean;
  changedBy: string;
  changedAt: string;
}
