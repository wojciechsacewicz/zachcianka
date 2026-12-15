-- Existing wishes start unpinned. No deployed data is rewritten.
ALTER TABLE items ADD COLUMN pinned_at TEXT;
CREATE INDEX IF NOT EXISTS items_pending_pins ON items(list_id, pinned_at)
  WHERE pinned_at IS NOT NULL AND completed_at IS NULL;

-- Sort order belongs to the viewer, not to the shared list.
CREATE TABLE IF NOT EXISTS list_sort_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  filter TEXT NOT NULL CHECK (filter IN ('pending', 'fulfilled')),
  mode TEXT NOT NULL CHECK (mode IN ('newest', 'oldest', 'priority', 'due', 'alphabetical')),
  PRIMARY KEY (user_id, list_id, filter)
);
