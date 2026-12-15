ALTER TABLE lists ADD COLUMN accent TEXT CHECK (
 accent IS NULL OR (length(accent)=7 AND substr(accent,1,1)='#' AND substr(accent,2) NOT GLOB '*[^0-9a-fA-F]*')
);

CREATE TABLE note_attachments (
 id TEXT PRIMARY KEY,
 list_note_id TEXT REFERENCES notes(id) ON DELETE CASCADE,
 paired_note_id TEXT REFERENCES paired_notes(id) ON DELETE CASCADE,
 note_id TEXT GENERATED ALWAYS AS (coalesce(list_note_id,paired_note_id)) VIRTUAL,
 content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/webp')),
 byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 307200),
 width INTEGER NOT NULL CHECK(width BETWEEN 1 AND 2048),
 height INTEGER NOT NULL CHECK(height BETWEEN 1 AND 2048),
 bytes BLOB NOT NULL CHECK(length(bytes)=byte_size),
 created_at TEXT NOT NULL,
 CHECK((list_note_id IS NULL) <> (paired_note_id IS NULL))
);
CREATE INDEX note_attachments_note ON note_attachments(note_id);

CREATE TABLE notification_images (
 notification_id TEXT PRIMARY KEY NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
 content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/webp')),
 byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 307200),
 digest TEXT NOT NULL,
 bytes BLOB NOT NULL CHECK(length(bytes)=byte_size)
);

CREATE VIEW attachment_usage AS
 SELECT l.owner_id,l.id AS list_id,a.byte_size FROM attachments a
 JOIN items i ON i.id=a.item_id JOIN lists l ON l.id=i.list_id
 UNION ALL
 SELECT l.owner_id,l.id,a.byte_size FROM note_attachments a
 JOIN notes n ON n.id=a.list_note_id JOIN lists l ON l.id=n.list_id
 UNION ALL
 SELECT n.creator_id,NULL,a.byte_size FROM note_attachments a
 JOIN paired_notes n ON n.id=a.paired_note_id
 UNION ALL
 SELECT n.sender_id,NULL,a.byte_size FROM notification_images a
 JOIN notifications n ON n.id=a.notification_id;
