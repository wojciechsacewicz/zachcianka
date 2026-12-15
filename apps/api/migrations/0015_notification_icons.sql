ALTER TABLE notifications ADD COLUMN icon TEXT NOT NULL DEFAULT 'message'
 CHECK(icon IN ('message','heart','gift','cart','bell','star','calendar','check','coffee','home','custom'));

CREATE TABLE notification_icons (
 notification_id TEXT PRIMARY KEY NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
 content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/webp')),
 byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 24576),
 digest TEXT NOT NULL,
 bytes BLOB NOT NULL CHECK(length(bytes)=byte_size)
);

DROP VIEW attachment_usage;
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
 JOIN notifications n ON n.id=a.notification_id
 UNION ALL
 SELECT n.sender_id,NULL,a.byte_size FROM notification_icons a
 JOIN notifications n ON n.id=a.notification_id;
