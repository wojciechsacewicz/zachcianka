ALTER TABLE oauth_tokens ADD COLUMN family_id TEXT;
UPDATE oauth_tokens SET family_id=access_hash WHERE family_id IS NULL;
CREATE INDEX oauth_tokens_family ON oauth_tokens(family_id);
ALTER TABLE lists ADD COLUMN owner_revision INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX list_single_owner ON list_members(list_id) WHERE role='owner';
