-- 0012_miles_cap_and_memory: Miles phase 4, the AI cost ledger, the cap, the kill switch and client memory (23 Dec 2026).
-- Additive only. No AI model is called in this phase and nothing here can spend: cap_live is 0, so the
-- cap in force is $0. Only a later migration may set cap_live to 1; no screen and no code path does.
--
-- One row, id 'miles'. Money is whole microdollars (1,000,000 = $1), so sums are exact.
--   cap_live   0: the cap in force is $0, whatever is stored. 1: the stored caps are in force.
--   event_cap  $25 per event, month_cap $75 per calendar month (UTC), decided 22 Dec 2026
--   stopped    the kill switch: 1 refuses every call, whatever the caps say
CREATE TABLE IF NOT EXISTS miles_ai_settings (
  id TEXT NOT NULL,
  cap_live INTEGER NOT NULL DEFAULT 0,
  event_cap INTEGER NOT NULL DEFAULT 25000000,
  month_cap INTEGER NOT NULL DEFAULT 75000000,
  stopped INTEGER NOT NULL DEFAULT 0,
  changed_by TEXT,
  changed_at TEXT,
  PRIMARY KEY (id),
  CHECK (cap_live IN (0, 1)),
  CHECK (stopped IN (0, 1)),
  CHECK (event_cap >= 0 AND month_cap >= 0)
);
INSERT OR IGNORE INTO miles_ai_settings (id) VALUES ('miles');

-- The ledger: one row per model call, written BEFORE the call at the most it could cost, then set to
-- what it did cost. A call that dies keeps its full reservation. Event and month spend are sums of
-- these rows, so there is no second total to drift, and the check and the write are one statement.
CREATE TABLE IF NOT EXISTS miles_ai_calls (
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  month TEXT NOT NULL,
  cost INTEGER NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reserved',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  settled_at TEXT,
  PRIMARY KEY (id),
  CHECK (cost >= 0),
  CHECK ((status IN ('reserved', 'done', 'failed')))
);
CREATE INDEX IF NOT EXISTS miles_ai_calls_event_idx ON miles_ai_calls (event_id);
CREATE INDEX IF NOT EXISTS miles_ai_calls_month_idx ON miles_ai_calls (month);

-- One row per warning already sent (80% and 100% of a cap), so each goes out once.
CREATE TABLE IF NOT EXISTS miles_cap_alerts (
  id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (id)
);

-- What a client asked for before, by client_id. Read only for that same client.
CREATE TABLE IF NOT EXISTS miles_client_memory (
  id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  asked TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS miles_client_memory_client_idx ON miles_client_memory (client_id, created_at);
