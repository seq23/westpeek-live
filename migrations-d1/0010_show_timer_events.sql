-- 0010_show_timer_events: the show clock for Miles phase 1 (22 Dec 2026). Additive only.
-- One row per crew press on a segment's timer: start, pause, resume or advance (move to the next
-- segment). Rows are only ever appended; the clock a speaker sees is a replay of them
-- (services/run-of-show/showTimer.ts), so a reconnecting browser can never lose or invent time.
--   id          tmr-<event>-<client key>: the client's key makes a retried press a no-op
--   reason      why the crew pressed it (the post-show log reads this)
--   actor_role  owner, operator or the crew role on the cookie
CREATE TABLE IF NOT EXISTS v6_show_timer_events (
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (id),
  CHECK ((action IN ('start', 'pause', 'resume', 'advance')))
);
CREATE INDEX IF NOT EXISTS v6_show_timer_events_event_idx ON v6_show_timer_events (event_id, created_at);
