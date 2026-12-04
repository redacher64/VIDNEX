-- Migration 0012: Server-side short-lived cookie store bound to HMAC download tokens
-- Eliminates passing upstream cookies in URL query parameters (?ck=)

CREATE TABLE IF NOT EXISTS download_tokens (
  token_id TEXT PRIMARY KEY,
  cookie_value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_download_tokens_expires_at
  ON download_tokens(expires_at);
