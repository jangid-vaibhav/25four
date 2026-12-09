-- Customer accounts. Email and name are encrypted (AES-GCM) before they are
-- stored; *_idx columns hold keyed hashes (HMAC-SHA256) so rows can be looked
-- up without storing the plain value.
CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  email_idx      TEXT NOT NULL UNIQUE,
  email_enc      TEXT NOT NULL,
  name_enc       TEXT,
  google_sub_idx TEXT UNIQUE,
  created_at     INTEGER NOT NULL,
  last_login_at  INTEGER NOT NULL
);

-- Signed-in sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

-- One pending email sign-in code per address, stored as a keyed hash.
CREATE TABLE login_codes (
  email_idx    TEXT PRIMARY KEY,
  code_hash    TEXT NOT NULL,
  expires_at   INTEGER NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  sends        INTEGER NOT NULL DEFAULT 1,
  window_start INTEGER NOT NULL
);

-- Fixed-window counters for rate limits (keys are hashed IPs or emails).
CREATE TABLE rate_limits (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
