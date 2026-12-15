-- Optional OpenUI Lang rendered from a controlled block library. Existing Markdown survives unchanged.
ALTER TABLE notes ADD COLUMN rich_content TEXT;
ALTER TABLE notes ADD COLUMN cover_url TEXT;
ALTER TABLE paired_notes ADD COLUMN rich_content TEXT;
ALTER TABLE paired_notes ADD COLUMN cover_url TEXT;
