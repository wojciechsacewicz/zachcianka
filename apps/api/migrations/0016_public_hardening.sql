DROP VIEW social_contacts;
CREATE VIEW social_contacts(user_id,peer_id) AS
  SELECT requester_id,recipient_id FROM friendships WHERE accepted_at IS NOT NULL
  UNION
  SELECT recipient_id,requester_id FROM friendships WHERE accepted_at IS NOT NULL
  UNION
  SELECT me.user_id,peer.user_id FROM list_members me
  JOIN lists l ON l.id=me.list_id AND l.archived_at IS NULL
  JOIN list_members peer ON peer.list_id=me.list_id AND peer.user_id<>me.user_id
  WHERE me.role='owner' OR peer.role='owner';

CREATE INDEX IF NOT EXISTS attempts_time ON login_attempts(occurred_at);
