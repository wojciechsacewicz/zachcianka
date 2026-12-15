-- The last explicitly chosen New Wish notification value belongs to the account.
ALTER TABLE users ADD COLUMN notify_new_wishes INTEGER NOT NULL DEFAULT 0 CHECK(notify_new_wishes IN (0,1));

-- Optimistic concurrency for existing list-scoped notes. Existing rows remain intact.
ALTER TABLE notes ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

-- Shared notes are scoped to exactly two users, never a global collection.
-- Access is checked against current shared list membership on every operation.
CREATE TABLE paired_notes (
  id TEXT PRIMARY KEY,
  user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow' CHECK(color IN ('yellow','pink','blue','green','lilac')),
  rotation INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(user_a_id < user_b_id)
);
CREATE INDEX paired_notes_pair ON paired_notes(user_a_id,user_b_id,created_at);
