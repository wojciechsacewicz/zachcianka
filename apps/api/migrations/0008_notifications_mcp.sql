-- Persistent private notifications and atomic MCP write idempotency.
CREATE TABLE notifications (
 id TEXT PRIMARY KEY,
 sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 message TEXT NOT NULL,
 redirect_url TEXT,
 idempotency_key TEXT NOT NULL,
 created_at TEXT NOT NULL,
 read_at TEXT,
 UNIQUE(sender_id, idempotency_key),
 CHECK(sender_id <> recipient_id)
);
CREATE INDEX notifications_inbox ON notifications(recipient_id,created_at DESC,id DESC);
CREATE INDEX notifications_unread ON notifications(recipient_id,read_at);
CREATE INDEX notifications_sender_rate ON notifications(sender_id,created_at);

CREATE TABLE mcp_item_batches (
 id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
 operation_key TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 response_json TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(actor_id, operation_key)
);
CREATE INDEX mcp_item_batches_recent ON mcp_item_batches(actor_id,created_at);
