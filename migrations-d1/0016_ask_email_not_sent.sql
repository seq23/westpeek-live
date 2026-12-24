-- 0016_ask_email_not_sent: an ask whose owner could not be emailed says so (24 Dec 2026). Additive only.
ALTER TABLE v6_support_requests ADD COLUMN email_not_sent INTEGER;
