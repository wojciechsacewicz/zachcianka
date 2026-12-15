import { cleanImage, type UploadedImage } from "./attachments.js";
import { AppError } from "./security.js";
import {
  type Attachment,
  type NoteAttachment,
  now,
  type Store,
  storageLimits,
} from "./storage.js";

const missing = () =>
  new AppError(404, "Image or parent not found.", "not_found");
const denied = () =>
  new AppError(403, "You cannot edit these images.", "forbidden");
const itemAccess = `SELECT i.id AS parent_id,l.owner_id,m.user_id,
 (m.role IN ('owner','editor') AND l.archived_at IS NULL) AS writable
 FROM items i JOIN lists l ON l.id=i.list_id JOIN list_members m ON m.list_id=l.id`;
export const pairedNoteSource = `FROM paired_notes n JOIN social_contacts c
 ON c.user_id IN (n.user_a_id,n.user_b_id)
 AND c.peer_id=CASE WHEN c.user_id=n.user_a_id THEN n.user_b_id ELSE n.user_a_id END`;
const noteAccess = `SELECT n.id AS parent_id,l.owner_id,m.user_id,
 (m.role IN ('owner','editor') AND l.archived_at IS NULL) AS writable,0 AS paired
 FROM notes n JOIN lists l ON l.id=n.list_id JOIN list_members m ON m.list_id=l.id
 UNION ALL
 SELECT n.id,n.creator_id,c.user_id,1,1 ${pairedNoteSource}`;

const targets = {
  item: {
    table: "attachments",
    parent: "item_id",
    access: itemAccess,
    columns: "item_id",
    values: "p.parent_id",
    match: "a.item_id=p.parent_id",
  },
  note: {
    table: "note_attachments",
    parent: "note_id",
    access: noteAccess,
    columns: "list_note_id,paired_note_id",
    values:
      "CASE WHEN p.paired=0 THEN p.parent_id END,CASE WHEN p.paired=1 THEN p.parent_id END",
    match: "a.note_id=p.parent_id AND (a.paired_note_id IS NOT NULL)=p.paired",
  },
};
type Media = { item: Attachment; note: NoteAttachment };
type Kind = keyof Media;
function selection(kind: Kind) {
  const { table, parent, access, match } = targets[kind];
  return `SELECT a.id,a.${parent},a.content_type,a.byte_size,a.width,a.height,a.created_at
 FROM ${table} a JOIN (${access}) p ON ${match} WHERE p.user_id=?`;
}

export async function assertUploadAccess(
  db: Store,
  userId: string,
  kind: Kind,
  parentId: string,
) {
  const row = await db.get<{ writable: number }>(
    `SELECT writable FROM (${targets[kind].access}) WHERE user_id=? AND parent_id=?`,
    userId,
    parentId,
  );
  if (!row) throw missing();
  if (!row.writable) throw denied();
}

export async function upload<K extends Kind>(
  db: Store,
  userId: string,
  kind: K,
  parentId: string,
  id: string,
  image: UploadedImage,
) {
  const { table, parent, access, columns, values } = targets[kind];
  const { contentType } = image;
  const { bytes, width, height } = cleanImage(image.bytes, contentType);
  const [_, result] = await db.batch([
    {
      sql: `INSERT OR IGNORE INTO ${table}(id,${columns},content_type,byte_size,width,height,bytes,created_at)
    SELECT ?,${values},?,?,?,?,?,? FROM (${access}) p
    WHERE p.user_id=? AND p.parent_id=? AND p.writable
    AND (SELECT count(*) FROM ${table} WHERE ${parent}=p.parent_id)<3
    AND (SELECT coalesce(sum(byte_size),0) FROM attachment_usage WHERE owner_id=p.owner_id)+?<=${storageLimits.ownerBytes}
    AND (SELECT coalesce(sum(byte_size),0) FROM attachment_usage)+?<=${storageLimits.totalBytes}`,
      values: [
        id,
        contentType,
        bytes.byteLength,
        width,
        height,
        bytes,
        now(),
        userId,
        parentId,
        bytes.byteLength,
        bytes.byteLength,
      ],
    },
    {
      sql: `${selection(kind)} AND p.writable AND a.id=? AND p.parent_id=?`,
      values: [userId, id, parentId],
    },
  ]);
  const saved = result?.results[0];
  if (saved) return saved as Media[K];
  await assertUploadAccess(db, userId, kind, parentId);
  if (await db.get(`SELECT 1 FROM ${table} WHERE id=?`, id)) throw missing();
  throw new AppError(
    409,
    "Image limit reached. Remove a photo and try again.",
    "attachment_limit",
  );
}

export async function download<K extends Kind>(
  db: Store,
  userId: string,
  kind: K,
  id: string,
) {
  const { table, parent, access, match } = targets[kind];
  const row = await db.get<Media[K] & { bytes: number[] }>(
    `SELECT a.id,a.${parent},a.content_type,a.byte_size,a.width,a.height,a.created_at,a.bytes
 FROM ${table} a JOIN (${access}) p ON ${match} WHERE p.user_id=? AND a.id=?`,
    userId,
    id,
  );
  if (!row) throw missing();
  return { ...row, bytes: new Uint8Array(row.bytes) };
}

export async function removeImage(
  db: Store,
  userId: string,
  kind: Kind,
  id: string,
) {
  const { table, access, match } = targets[kind];
  const deleted = await db.run(
    `DELETE FROM ${table} AS a WHERE id=? AND EXISTS(
 SELECT 1 FROM (${access}) p WHERE ${match} AND p.user_id=? AND p.writable)`,
    id,
    userId,
  );
  if (deleted.meta.changes !== 1) {
    if (await db.get(`${selection(kind)} AND a.id=?`, userId, id))
      throw denied();
    throw missing();
  }
  return { ok: true };
}

export function noteImages(db: Store, userId: string, noteId?: string) {
  const sql =
    selection("note") +
    (noteId ? " AND a.note_id=?" : "") +
    " ORDER BY a.created_at,a.id";
  return db.all<NoteAttachment>(sql, userId, ...(noteId ? [noteId] : []));
}
