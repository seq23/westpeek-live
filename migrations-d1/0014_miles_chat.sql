-- Miles typed chat (free AI only). Additive: one new table, nothing existing is changed.
-- One row per typed question: what was asked, what he said, and which free model was used.
-- The rows also carry the per-person limits, so a limit cannot be passed by asking twice at once.
CREATE TABLE IF NOT EXISTS miles_chats (
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  asker_role TEXT NOT NULL,
  asker_key TEXT NOT NULL,
  address_key TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'pending',
  model TEXT NOT NULL DEFAULT '',
  ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS miles_chats_event_idx ON miles_chats (event_id, created_at);
CREATE INDEX IF NOT EXISTS miles_chats_asker_idx ON miles_chats (asker_key, created_at);
CREATE INDEX IF NOT EXISTS miles_chats_address_idx ON miles_chats (address_key, created_at);
