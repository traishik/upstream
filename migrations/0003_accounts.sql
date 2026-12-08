-- Accounts for saved roles and the optional newsletter. Still no IP addresses or user agents stored.
CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,          -- lowercased
  name            TEXT,                          -- from Google, if they signed in with it
  google_sub      TEXT UNIQUE,                   -- Google's stable account id
  created_at      TEXT NOT NULL,
  last_login_at   TEXT,
  prefs           TEXT NOT NULL DEFAULT '{}',    -- JSON: functions, levels, locations, workplace, companies
  newsletter      INTEGER NOT NULL DEFAULT 0,    -- explicit opt-in only
  newsletter_at   TEXT,                          -- when they opted in or out (consent record)
  newsletter_src  TEXT,                          -- 'signin' | 'account' | 'unsubscribe'
  unsub_token     TEXT NOT NULL UNIQUE           -- one-click unsubscribe link, works without signing in
);

-- One-time email sign-in links. Only a hash of the token is stored; links expire after 20 minutes.
CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash  TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  newsletter  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);
CREATE INDEX IF NOT EXISTS login_tokens_email ON login_tokens (email, created_at);

-- Signed-in browsers. The cookie holds a random id; only its hash is stored.
CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS saved_jobs (
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id    TEXT NOT NULL,
  title     TEXT NOT NULL,
  company   TEXT NOT NULL,
  saved_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, job_id)
);
