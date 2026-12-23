/**
 * Miles, West Peek's AI producer (phase 3: the button concierge). No model is called anywhere:
 * every reply is built by code from the event's own rows.
 */
export type MilesButton = "start_time" | "join" | "package" | "person";
export type MilesAskerRole = "visitor" | "attendee" | "vip" | "sponsor" | "client";
/** The page the concierge sits on; it decides which identity counts, never what the identity may see. */
export type MilesSurface = "venue" | "sponsor" | "client";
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
