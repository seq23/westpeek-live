-- 0015_attendee_return_claims: an emailed return link works once (24 Dec 2026). Additive only.
--
-- One row per link already used. The id is the SHA-256 of the whole signed token, so the link itself is
-- never stored. The insert is the check: two taps at the same moment, one row, one let in.
CREATE TABLE IF NOT EXISTS attendee_return_claims (
  id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (id)
);
