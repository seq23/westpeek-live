-- 0011_miles_concierge: Miles phase 3, the button concierge and the producer's phone alert (23 Dec 2026).
-- Additive only. No AI: every reply Miles gives is built by code from the event's own rows.
--
-- v6_support_requests becomes a ticket a person can answer. Rows written before this migration read
-- as source 'form', with no owner and no reply-by time, and keep working.
--   source      'form' (the help form) or 'miles' (Talk to a person)
--   asker_role  attendee, vip, sponsor or client; visitor when nobody has registered on that browser
--   asker_key   who may read the answer back: an attendee id, a guest id, or this browser's own random key
--   topic       question, broken or legal: the asker picks it, nothing guesses it
--   owner       who answers: scooter, sequoia or host (the hand-off table, services/miles/handoff.ts)
--   reply_by    the time the asker was told, never vague
ALTER TABLE v6_support_requests ADD COLUMN source TEXT NOT NULL DEFAULT 'form';
ALTER TABLE v6_support_requests ADD COLUMN asker_role TEXT;
ALTER TABLE v6_support_requests ADD COLUMN asker_key TEXT;
ALTER TABLE v6_support_requests ADD COLUMN asker_name TEXT;
ALTER TABLE v6_support_requests ADD COLUMN topic TEXT;
ALTER TABLE v6_support_requests ADD COLUMN message TEXT;
ALTER TABLE v6_support_requests ADD COLUMN owner TEXT;
ALTER TABLE v6_support_requests ADD COLUMN owner_name TEXT;
ALTER TABLE v6_support_requests ADD COLUMN reply_by TEXT;
ALTER TABLE v6_support_requests ADD COLUMN reply TEXT;
ALTER TABLE v6_support_requests ADD COLUMN replied_by TEXT;
ALTER TABLE v6_support_requests ADD COLUMN replied_at TEXT;

-- Every button press and the exact words Miles answered with. Appended, never edited.
CREATE TABLE IF NOT EXISTS miles_messages (
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  client_slug TEXT NOT NULL DEFAULT '',
  asker_role TEXT NOT NULL,
  asker_key TEXT NOT NULL,
  button TEXT NOT NULL,
  note TEXT,
  reply TEXT NOT NULL,
  ticket_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (id),
  CHECK ((button IN ('start_time', 'join', 'package', 'person')))
);
CREATE INDEX IF NOT EXISTS miles_messages_event_idx ON miles_messages (event_id, created_at);

-- The phones that asked for show alerts. A phone that turns alerts off, or whose browser dropped the
-- subscription, is switched off (disabled_at), never deleted.
CREATE TABLE IF NOT EXISTS miles_push_phones (
  id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  added_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  disabled_at TEXT,
  PRIMARY KEY (id)
);

-- One alert: when it was raised, when a push service first took it, when a phone first showed it.
-- shown_at minus created_at is the "under 60 seconds" the rehearsal is judged on.
CREATE TABLE IF NOT EXISTS miles_alerts (
  id TEXT NOT NULL,
  event_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  ticket_id TEXT,
  phones INTEGER NOT NULL DEFAULT 0,
  accepted INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sent_at TEXT,
  shown_at TEXT,
  PRIMARY KEY (id),
  CHECK ((kind IN ('client_ask', 'outage', 'test')))
);
CREATE INDEX IF NOT EXISTS miles_alerts_created_idx ON miles_alerts (created_at DESC);

-- The app's own Web Push signing key pair (RFC 8292), made by the app the first time a phone turns
-- alerts on. It belongs to no outside account and can only sign notifications to the phones above.
CREATE TABLE IF NOT EXISTS miles_push_keys (
  id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  private_jwk TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (id)
);
