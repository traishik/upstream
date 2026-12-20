-- Insights newsletter (weekly market recap + monthly/quarterly/yearly reviews), separate from the weekly job-alert email.
ALTER TABLE users ADD COLUMN insights INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN insights_at TEXT;
