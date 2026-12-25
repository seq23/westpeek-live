-- When a show first became ended. updated_at moves on every later change, so it cannot say when the show stopped.
ALTER TABLE runtime_events ADD COLUMN ended_at TEXT;
