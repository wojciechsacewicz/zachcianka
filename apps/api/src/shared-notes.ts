import { noteImages, pairedNoteSource } from "./media.js";
import { AppError } from "./security.js";
import { Store, now, uuid, type User, type Note, type Value } from "./storage.js";
import { editedNoteColumns, richNoteColumns, type RichNoteBlocks } from "./rich-notes.js";

const inaccessible=()=>new AppError(404,"This note is not shared with you.","not_found");
const stale=()=>new AppError(409,"This note changed on another device. Your edits were not overwritten.","note_conflict");

function partners(db:Store,user:User){
 return db.all<{id:string;username:string;displayName:string}>(`SELECT u.id,u.username,u.display_name AS displayName
  FROM social_contacts c JOIN users u ON u.id=c.peer_id WHERE c.user_id=? ORDER BY u.display_name,u.id`,user.id);
}

export async function notesFeed(db:Store,user:User){
 const [people,shared,legacy,images]=await Promise.all([
  partners(db,user),
  db.all<Note>(`SELECT n.*,NULL AS list_id,'shared' AS scope,
    c.peer_id AS partner_id,
    NULL AS list_name,1 AS can_edit
   ${pairedNoteSource} WHERE c.user_id=?
   ORDER BY n.created_at DESC`,user.id),
  db.all<Note>(`SELECT n.*,'list' AS scope,NULL AS partner_id,l.name AS list_name,
    CASE WHEN m.role IN ('owner','editor') AND l.archived_at IS NULL THEN 1 ELSE 0 END AS can_edit
    FROM notes n JOIN lists l ON l.id=n.list_id
    JOIN list_members m ON m.list_id=l.id WHERE m.user_id=?
    ORDER BY n.created_at DESC`,user.id),
  noteImages(db,user.id)
 ]);
 const byNote=Map.groupBy(images,image=>image.note_id);
 return {people,notes:[...shared,...legacy].map(note=>({...note,attachments:byNote.get(note.id)??[]})).sort((a,b)=>b.created_at.localeCompare(a.created_at))};
}

/** Compact MCP discovery: no full note bodies or rich layouts enter the model context. */
export async function noteSummaries(db:Store,user:User,limit:number,cursor?:string){
 const values:Value[]=[user.id,user.id];
 if(cursor)values.push(cursor);
 values.push(limit+1);
 const [people,rows]=await Promise.all([
  partners(db,user),
  db.all<Pick<Note,"id"|"title"|"color"|"revision"|"scope"|"list_id"|"partner_id"|"list_name"|"can_edit"|"updated_at">&{has_rich:number}>(
   `WITH accessible AS (
    SELECT n.id,n.title,n.color,n.revision,n.updated_at,n.rich_content IS NOT NULL AS has_rich,
     NULL AS list_id,'shared' AS scope,c.peer_id AS partner_id,
     NULL AS list_name,1 AS can_edit
    ${pairedNoteSource} WHERE c.user_id=?
    UNION ALL
    SELECT n.id,n.title,n.color,n.revision,n.updated_at,n.rich_content IS NOT NULL,
     n.list_id,'list',NULL,l.name,CASE WHEN m.role IN ('owner','editor') AND l.archived_at IS NULL THEN 1 ELSE 0 END
    FROM notes n JOIN lists l ON l.id=n.list_id JOIN list_members m ON m.list_id=l.id WHERE m.user_id=?
   ) SELECT * FROM accessible ${cursor?"WHERE id>?":""} ORDER BY id LIMIT ?`,...values)
 ]);
 const notes=rows.slice(0,limit);
 return {people,notes,nextCursor:rows.length>limit?notes.at(-1)?.id??null:null};
}

export async function readNote(db:Store,user:User,id:string){
 const paired=await pairedAccess(db,user,id);
 if(paired){
  const {user_a_id: _a,user_b_id: _b,...note}=paired.note;
  return {...note,attachments:await noteImages(db,user.id,id),list_id:null,scope:"shared" as const,partner_id:paired.partnerId,list_name:null,can_edit:1};
 }
 const note=await db.get<Note>(`SELECT n.*,'list' AS scope,NULL AS partner_id,l.name AS list_name,
   CASE WHEN m.role IN ('owner','editor') AND l.archived_at IS NULL THEN 1 ELSE 0 END AS can_edit
   FROM notes n JOIN lists l ON l.id=n.list_id JOIN list_members m ON m.list_id=l.id
   WHERE n.id=? AND m.user_id=?`,id,user.id);
 if(!note)throw inaccessible();
 return {...note,attachments:await noteImages(db,user.id,id)};
}

export async function createPairedNote(db:Store,user:User,partnerId:string,input:{title:string;body:string;color:Note["color"];rich?:RichNoteBlocks}){
 if(partnerId===user.id)throw inaccessible();
 const [a,b]=[user.id,partnerId].sort() as [string,string];
 const id=uuid(),ts=now(),rotation=Math.floor(Math.random()*7)-3;
 const rich=richNoteColumns(input.rich,input.body);
 const inserted=await db.get<Note>(`INSERT INTO paired_notes
  (id,user_a_id,user_b_id,creator_id,title,body,rich_content,cover_url,color,rotation,created_at,updated_at)
  SELECT ?,?,?,?,?,?,?,?,?,?,?,?
  WHERE EXISTS(SELECT 1 FROM social_contacts WHERE user_id=? AND peer_id=?) RETURNING *`,
  id,a,b,user.id,input.title,rich.body,rich.rich_content,rich.cover_url,input.color,rotation,ts,ts,user.id,partnerId);
 if(!inserted)throw inaccessible();
 return {...inserted,
  list_id:null,scope:"shared" as const,partner_id:partnerId,list_name:null,can_edit:1};
}

async function pairedAccess(db:Store,user:User,id:string){
 const note=await db.get<Note & {user_a_id:string;user_b_id:string;partner_id:string}>(
  `SELECT n.*,c.peer_id AS partner_id ${pairedNoteSource} WHERE n.id=? AND c.user_id=?`,id,user.id);
 return note?{note,partnerId:note.partner_id}:null;
}

const canModifyPair=`EXISTS(SELECT 1 ${pairedNoteSource} WHERE n.id=paired_notes.id AND c.user_id=?)`;

export async function savePairedNote(db:Store,user:User,id:string,input:{title?:string;body?:string;color?:Note["color"];rich?:RichNoteBlocks|null;expectedRevision:number}){
 const access=await pairedAccess(db,user,id);
 if(!access)return null;
 const {note,partnerId}=access;
 const rich=editedNoteColumns(input,note);
 const saved=await db.get<Note>(`UPDATE paired_notes
  SET title=?,body=?,rich_content=?,cover_url=?,color=?,updated_at=?,revision=revision+1
  WHERE id=? AND revision=? AND ${canModifyPair} RETURNING *`,
   input.title??note.title,rich.body,rich.rich_content,rich.cover_url,input.color??note.color,now(),id,
   input.expectedRevision,user.id);
 if(!saved){
  if(!await pairedAccess(db,user,id))throw inaccessible();
  throw stale();
 }
 return {...saved,
  list_id:null,scope:"shared" as const,partner_id:partnerId,list_name:null,can_edit:1};
}

export async function removePairedNote(db:Store,user:User,id:string,expectedRevision:number){
 const access=await pairedAccess(db,user,id);
 if(!access)return null;
 const result=await db.get(`DELETE FROM paired_notes WHERE id=? AND revision=?
   AND ${canModifyPair} RETURNING id`,id,expectedRevision,user.id);
 if(!result){
  if(!await pairedAccess(db,user,id))throw inaccessible();
  throw stale();
 }
 return {deleted:true};
}

export function noteConflict(){return stale();}
