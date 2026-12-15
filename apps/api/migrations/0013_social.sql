CREATE TABLE friendships (
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_at TEXT,
  CHECK(requester_id <> recipient_id)
);
CREATE UNIQUE INDEX friendship_pair ON friendships(
  min(requester_id,recipient_id), max(requester_id,recipient_id)
);
CREATE INDEX friendship_sent ON friendships(requester_id,accepted_at,recipient_id);
CREATE INDEX friendship_received ON friendships(recipient_id,accepted_at,requester_id);

CREATE VIEW social_contacts(user_id,peer_id) AS
  SELECT requester_id,recipient_id FROM friendships WHERE accepted_at IS NOT NULL
  UNION
  SELECT recipient_id,requester_id FROM friendships WHERE accepted_at IS NOT NULL
  UNION
  SELECT me.user_id,peer.user_id FROM list_members me
  JOIN lists l ON l.id=me.list_id AND l.archived_at IS NULL
  JOIN list_members peer ON peer.list_id=me.list_id AND peer.user_id<>me.user_id;

CREATE TABLE invitation_groups (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL
);
CREATE INDEX invitation_groups_owner ON invitation_groups(owner_id);
CREATE TABLE invitation_group_members (
  group_id TEXT NOT NULL REFERENCES invitation_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(group_id,user_id)
);
CREATE INDEX invitation_group_users ON invitation_group_members(user_id);
