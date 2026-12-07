-- 0014_add_x_oauth_tokens.sql
-- Purely additive single-row store for X API v2 OAuth 2.0 User Context token rotation.
-- Stores only the active production access/refresh token pair; never exposed via public APIs.

CREATE TABLE IF NOT EXISTS x_oauth_tokens (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  scope TEXT,
  updated_at_ms INTEGER NOT NULL
);
