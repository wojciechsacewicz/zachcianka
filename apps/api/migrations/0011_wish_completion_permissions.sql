-- Add narrowly scoped wish-completion access without rebuilding D1 tables or changing
-- existing viewer/editor memberships. Legacy invitations remain view-only by default.
ALTER TABLE list_members ADD COLUMN can_complete INTEGER NOT NULL DEFAULT 0 CHECK(can_complete IN (0,1));
ALTER TABLE invitations ADD COLUMN can_complete INTEGER NOT NULL DEFAULT 0 CHECK(can_complete IN (0,1));
