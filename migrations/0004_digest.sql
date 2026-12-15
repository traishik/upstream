-- Weekly job-alert email: when the last one went out (so each email only has roles that are new since then).
ALTER TABLE users ADD COLUMN digest_at TEXT;
