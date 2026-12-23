-- 0013_miles_reminders: Miles phase 2, the reminder ladder and the morning report (23 Dec 2026).
-- Additive only. As shipped no wording is approved, so nothing can send: an email needs a partner's yes
-- on its exact words (this table) AND the event's own switch (event_guest_states, kind miles_reminders).
--
-- One row per wording. text_hash is the words that were approved: change the words and the yes is gone.
CREATE TABLE IF NOT EXISTS miles_template_approvals (
  id TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (id),
  CHECK (approved IN (0, 1))
);

-- One row per person per reminder, written BEFORE the email leaves, so two checks at once cannot both
-- send it. The id carries the event, the rung, the time it counts from and a hash of the address.
--   claimed  taken by a check; if it stays claimed, the check died and it is not known whether it left
--   failed   tried again by the next check, three tries in all
CREATE TABLE IF NOT EXISTS miles_sends (
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  rung TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'claimed',
  attempts INTEGER NOT NULL DEFAULT 1,
  reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (id),
  CHECK ((status IN ('claimed', 'sent', 'failed')))
);
CREATE INDEX IF NOT EXISTS miles_sends_event_idx ON miles_sends (event_id);

-- One row, id 'reminders': when the five-minute check last ran and what it did, so a check that has
-- stopped running shows on the page instead of looking like a quiet day.
CREATE TABLE IF NOT EXISTS miles_checks (
  id TEXT NOT NULL,
  ran_at TEXT NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (id)
);
