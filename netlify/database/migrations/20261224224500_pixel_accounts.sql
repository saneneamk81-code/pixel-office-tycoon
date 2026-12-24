CREATE TABLE pixel_accounts (
  username_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  session_hash TEXT UNIQUE,
  session_tag TEXT,
  session_expires_at TIMESTAMPTZ,
  progress JSONB,
  revision INTEGER NOT NULL DEFAULT 0,
  saved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE pixel_auth_limits (
  key TEXT PRIMARY KEY,
  bucket BIGINT NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts > 0)
);
CREATE INDEX pixel_auth_limits_bucket ON pixel_auth_limits(bucket);
