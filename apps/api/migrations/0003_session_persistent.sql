ALTER TABLE sessions ADD COLUMN persistent INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS oauth_token_expiry ON oauth_tokens(expires_at);
