import { groupRecipients } from "./social.js";
import * as Effect from "effect/Effect";
import { z } from "zod";
import { isValidEmoji, MAX_EMOJI_LENGTH } from "./emoji.js";
import { Store, now, storageLimits, uuid, type List, type Item, type User, type Note, type Statement, type Attachment, type PendingInvite } from "./storage.js";
import { assertUploadAccess, upload, download, removeImage } from "./media.js";
import { type UploadedImage } from "./attachments.js";
import { AppError, consumeLimits, hash, minutes } from "./security.js";

const INVITES_PER_PAIR_DAILY=3;
import { notesFeed as readNotesFeed, createPairedNote as insertPairedNote, savePairedNote, removePairedNote, noteConflict } from "./shared-notes.js";
import { defaultWishSortPreferences, orderWishes, wishSortModes, type WishFilter, type WishSortMode } from "./order.js";
import { editedNoteColumns, richNoteBlocks, richNoteColumns, wishRichBlocks } from "./rich-notes.js";

export const emojiInput=z.string().max(MAX_EMOJI_LENGTH).refine(isValidEmoji,"Choose one valid emoji.");

export const usernameInput=z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{3,24}$/);
export const accessInput=z.enum(["editor","viewer","completer"]);
export const inviteInput=z.object({username:usernameInput,role:accessInput.optional()}).strict();
export const groupInviteInput=z.object({id:z.uuid(),role:accessInput.optional()}).strict();
export const listInput=z.object({
 name:z.string().trim().min(1).max(80),
 kind:z.enum(["wishes","shopping","checklist"]).default("shopping"),
 emoji:emojiInput.default("🛒"),
 shareWith:inviteInput.optional()
}).strict();
export const restListInput=listInput.extend({shareGroup:groupInviteInput.optional()})
 .refine(input=>!(input.shareWith&&input.shareGroup),"Choose a person or a group.");
export const itemInput=z.object({
 title:z.string().trim().min(1).max(180),
 emoji:emojiInput.default("✨"),
 note:z.string().max(10000).default(""),
 rich:wishRichBlocks.optional(),
 priority:z.number().int().min(1).max(3).default(2),
 dueDate:z.iso.date().nullable().default(null),
 notify:z.boolean().default(false)
}).strict();
export const itemPatch=z.object({
 title:itemInput.shape.title.optional(),
 emoji:itemInput.shape.emoji.removeDefault().optional(),
 note:itemInput.shape.note.removeDefault().optional(),
 rich:wishRichBlocks.nullable().optional(),
 priority:itemInput.shape.priority.removeDefault().optional(),
 dueDate:itemInput.shape.dueDate.removeDefault().optional(),
 completed:z.boolean().optional()
}).strict();
export const wishSortInput=z.object({filter:z.enum(["pending","fulfilled"]),mode:z.enum(wishSortModes)}).strict();
export const noteInput=z.object({
 title:z.string().trim().max(120).default(""),
 body:z.string().max(20000).default(""),
 color:z.enum(["yellow","pink","blue","green","lilac"]).default("yellow"),
 rich:richNoteBlocks.optional()
}).strict();
export const notePatch=z.object({
 title:noteInput.shape.title.removeDefault().optional(),
 body:noteInput.shape.body.removeDefault().optional(),
 color:noteInput.shape.color.removeDefault().optional(),
 rich:richNoteBlocks.nullable().optional()
}).strict();
export const noteRestPatch=notePatch.extend({expectedRevision:z.number().int().min(1)}).strict();
export const preferencesInput=z.object({
 theme:z.enum(["light","dark","system"]).optional(),
 locale:z.enum(["pl","en","system"]).optional(),
 accent:z.string().regex(/^#[a-fA-F0-9]{6}$/).optional(),
 displayName:z.string().trim().min(1).max(50).optional(),
 notifyNewWishes:z.boolean().optional()
}).strict();
type ListCreate=z.infer<typeof restListInput>;
export type ListSelector={list_id?:string;list_name?:string;list_kind?:ListCreate["kind"]};
type ItemCreate=z.infer<typeof itemInput>;
type ItemPatch=z.infer<typeof itemPatch>;
type NoteCreate=z.infer<typeof noteInput>;
type NotePatch=z.infer<typeof notePatch>;
type Preferences=z.infer<typeof preferencesInput>;
export type ShareAccess="completer"|"viewer"|"editor";
function storedAccess(access:ShareAccess){
 return {role:access==="editor"?"editor" as const:"viewer" as const,canComplete:access==="completer"?1:0};
}

function invitationAccess(kind:List["kind"],access?:ShareAccess){
 const selected=access??(kind==="wishes"?"completer":"editor");
 if(selected==="completer"&&kind!=="wishes")throw new AppError(400,"Completion-only access is for wishlists.","invalid_permission");
 return storedAccess(selected);
}

const denied=()=>new AppError(403,"You cannot edit this list.","forbidden");
const missing=()=>new AppError(404,"This item does not exist or is not shared with you.","not_found");
function effect<A>(operation:()=>Promise<A>) {
 return Effect.tryPromise({
  try:operation,
  catch:(cause)=>cause instanceof AppError?cause:new AppError(500,"Unable to save changes.","database_error")
 });
}

/** All business operations validate list-scoped membership, including requests from MCP. */
export class ZachciankaService {
 constructor(private readonly db:Store){}
 dashboard(user:User){
  return effect(async()=>({lists:await this.db.lists(user.id),invitations:await this.db.invitations(user.id)}));
 }
 home(user:User,requested:string|null,itemId?:string|null){
  return effect(async()=>{
   const [lists,invitations,inbox,located]=await Promise.all([this.db.lists(user.id),this.db.invitations(user.id),this.db.get<{unread:number;friendRequests:number}>(
    `SELECT count(*) AS unread,(SELECT count(*) FROM friendships WHERE recipient_id=? AND accepted_at IS NULL) AS friendRequests
     FROM notifications WHERE recipient_id=? AND read_at IS NULL`,user.id,user.id),
    itemId?this.db.get<{list_id:string}>(`SELECT i.list_id FROM items i JOIN list_members m ON m.list_id=i.list_id
      WHERE i.id=? AND m.user_id=?`,itemId,user.id):undefined]);
   const selected=lists.find(list=>itemId?list.id===located?.list_id:!list.archived_at&&list.id===requested)
    ??lists.find(list=>!list.archived_at&&list.kind==="wishes");
   return {lists,invitations,unread:inbox?.unread??0,friendRequests:inbox?.friendRequests??0,detail:selected?await this.listDetail(user,selected,true):null};
  });
 }
 /** Resolve an explicit, authorized target without asking the model to discover IDs first. */
 resolveList(user:User,selector:ListSelector,mode:"read"|"write"|"owner"="write",includeArchived=false){
  return effect(async()=>{
   if(selector.list_id&&(selector.list_name||selector.list_kind))
    throw new AppError(400,"Use list_id OR list_name/list_kind.","validation_error");
   if(!selector.list_id&&!selector.list_name&&!selector.list_kind)
    throw new AppError(400,"Specify a list ID, exact name or kind.","validation_error");
   // Discovery needs only list identity and access, not dashboard item counts.
   const filters=["m.user_id=?"],values=[user.id];
   if(!includeArchived)filters.push("l.archived_at IS NULL");
   if(mode==="write")filters.push("m.role IN ('owner','editor')");
   if(mode==="owner")filters.push("m.role='owner'");
   if(selector.list_id){filters.push("l.id=?");values.push(selector.list_id);}
   if(selector.list_kind){filters.push("l.kind=?");values.push(selector.list_kind);}
   const candidates=await this.db.all<{id:string;name:string;kind:ListCreate["kind"];role:"owner"|"editor"|"viewer"}>(
    `SELECT l.id,l.name,l.kind,m.role FROM lists l JOIN list_members m ON m.list_id=l.id
     WHERE ${filters.join(" AND ")} ORDER BY l.id`,...values);
   // SQLite NOCASE is ASCII-only. Keep Unicode-normalized exact name matching.
   const name=selector.list_name?.normalize("NFC").toLowerCase();
   const eligible=name?candidates.filter(list=>list.name.normalize("NFC").toLowerCase()===name):candidates;
   if(eligible.length===0)throw new AppError(404,"No accessible matching list. Check name, kind and permissions.","list_not_found");
   if(eligible.length!==1)throw new AppError(409,"Ambiguous list; choose one ID: "+JSON.stringify(eligible.slice(0,10).map(({id,name,kind,role})=>({id,name,kind,role}))),"ambiguous_list");
   return eligible[0]!;
  });
 }
 profile(user:User,from:string,until:string){
  return effect(async()=>{
   const stats=await this.db.get<{total:number;addedThisMonth:number;completed:number;pending:number}>(`SELECT COUNT(*) AS total,
    COALESCE(SUM(i.created_at >= ? AND i.created_at < ?),0) AS addedThisMonth,
    COALESCE(SUM(i.completed_at IS NOT NULL),0) AS completed,
    COALESCE(SUM(i.completed_at IS NULL),0) AS pending
    FROM items i JOIN lists l ON l.id=i.list_id WHERE l.owner_id=? AND l.kind='wishes'`,from,until,user.id);
   return {registeredAt:user.created_at,...stats};
  });
 }
 detail(user:User,id:string){
  return effect(async()=>{
   const list=await this.db.list(id,user.id);
   if(!list)throw missing();
   return this.listDetail(user,list);
  });
 }
 private async listDetail(user:User,list:List,home=false){
   const {id}=list;
   const [items,notes,members,attachments,preferences,pendingInvites]=await Promise.all([
    this.db.items(id),
    home ? undefined : this.db.all<Note>("SELECT * FROM notes WHERE list_id=? ORDER BY created_at DESC",id),
    this.db.members(id),
    this.db.all<Attachment>(`SELECT a.id,a.item_id,a.content_type,a.byte_size,a.width,a.height,a.created_at FROM attachments a JOIN items i ON i.id=a.item_id WHERE i.list_id=? ORDER BY a.created_at`,id),
    this.db.all<{filter:WishFilter;mode:WishSortMode}>("SELECT filter,mode FROM list_sort_preferences WHERE user_id=? AND list_id=?",user.id,id),
    list.role!=="owner" ? [] : this.db.all<PendingInvite>(`SELECT inv.id,inv.role,u.username,u.display_name FROM invitations inv
      JOIN users u ON u.id=inv.invitee_id WHERE inv.list_id=? AND inv.status='pending' ORDER BY inv.created_at`,id)
   ]);
   const sortPreferences={...defaultWishSortPreferences};
   for(const preference of preferences)sortPreferences[preference.filter]=preference.mode;
   const orderedItems=!home&&list.kind==="wishes"?[
    ...orderWishes(items,"pending","newest"),...orderWishes(items,"fulfilled","newest")
   ]:items;
   return {list,items:orderedItems,notes,members,pendingInvites,attachments,sortPreferences};
 }
 checkUpload(user:User,kind:"item"|"note",parentId:string){
  return effect(()=>assertUploadAccess(this.db,user.id,kind,parentId));
 }
 createAttachment(user:User,itemId:string,id:string,image:UploadedImage){
  return effect(()=>upload(this.db,user.id,"item",itemId,id,image));
 }
 createNoteAttachment(user:User,noteId:string,id:string,image:UploadedImage){
  return effect(()=>upload(this.db,user.id,"note",noteId,id,image));
 }
 readAttachment(user:User,id:string){
  return effect(()=>download(this.db,user.id,"item",id));
 }
 readNoteAttachment(user:User,id:string){
  return effect(()=>download(this.db,user.id,"note",id));
 }
 deleteAttachment(user:User,id:string){
  return effect(()=>removeImage(this.db,user.id,"item",id));
 }
 deleteNoteAttachment(user:User,id:string){
  return effect(()=>removeImage(this.db,user.id,"note",id));
 }
 createList(user:User,input:ListCreate){
  return effect(async()=>{
   const id=uuid(),ts=now();
   const recipient=input.shareWith?await this.db.byUsername(input.shareWith.username):null;
   if(input.shareWith&&!recipient)throw new AppError(404,"No account with that username.","user_not_found");
   if(recipient?.id===user.id)throw new AppError(400,"You already own this list.","self_invite");
   const targets=input.shareGroup?await groupRecipients(this.db,user,input.shareGroup.id):recipient?[recipient.id]:[];
   const {role,canComplete}=invitationAccess(input.kind,input.shareWith?.role??input.shareGroup?.role);
   const statements:Statement[]=[
    {sql:"INSERT INTO lists(id,owner_id,name,kind,emoji,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",values:[id,user.id,input.name,input.kind,input.emoji,ts,ts]},
    {sql:"INSERT INTO list_members(list_id,user_id,role,joined_at) VALUES(?,?,'owner',?)",values:[id,user.id,ts]}
   ];
   for(const target of targets){
    statements.push({sql:"INSERT INTO invitations(id,list_id,inviter_id,invitee_id,role,can_complete,status,created_at) VALUES(?,?,?,?,?,?,'pending',?)",
     values:[uuid(),id,user.id,target,role,canComplete,ts]});
   }
   await this.db.batch(statements);
   return (await this.db.list(id,user.id))!;
  });
 }
 updateList(user:User,id:string,input:{name?:string;emoji?:string;accent?:string|null;archived?:boolean}){
  return effect(async()=>{
   const list=await this.db.list(id,user.id);
   if(!list)throw missing(); if(list.role!=="owner")throw denied();
   const ts=now();
   const result=await this.db.run(`UPDATE lists SET name=COALESCE(?,name),emoji=COALESCE(?,emoji),
    accent=CASE WHEN ? THEN ? ELSE accent END,
    archived_at=CASE WHEN ? THEN ? ELSE archived_at END,updated_at=?
    WHERE id=? AND owner_id=? AND owner_revision=?`,
    input.name??null,input.emoji??null,input.accent!==undefined,input.accent??null,input.archived!==undefined?1:0,input.archived?ts:null,ts,id,user.id,list.owner_revision);
   if(result.meta.changes!==1)throw new AppError(409,"List ownership changed. Reload and try again.","ownership_changed");
   return (await this.db.list(id,user.id))!;
  });
 }
 deleteList(user:User,id:string){
  return effect(async()=>{
   const list=await this.db.list(id,user.id);
   if(!list)throw missing();if(list.role!=="owner")throw denied();
   if(!list.archived_at)throw new AppError(409,"Archive the list first.","archive_first");
   // D1 changes can include cascaded members/items/notes; RETURNING counts the list itself.
   const deleted=await this.db.get<{id:string}>("DELETE FROM lists WHERE id=? AND owner_id=? AND owner_revision=? AND archived_at IS NOT NULL RETURNING id",id,user.id,list.owner_revision);
   if(!deleted)throw new AppError(409,"List ownership or archive status changed. Reload and try again.","list_changed");
   return {deleted:true};
  });
 }
 leaveList(user:User,id:string){
  return effect(async()=>{
   const list=await this.db.list(id,user.id);
   if(!list)throw missing();
   if(list.role==="owner")throw new AppError(409,"Transfer ownership before leaving.","owner_must_transfer");
   const result=await this.db.run("DELETE FROM list_members WHERE list_id=? AND user_id=? AND role<>'owner'",id,user.id);
   if(result.meta.changes!==1)throw new AppError(409,"List membership changed. Reload and try again.","membership_changed");
   return {left:true};
  });
 }
 transferList(user:User,id:string,newOwnerId:string){
  return effect(async()=>{
   const list=await this.db.list(id,user.id);
   if(!list)throw missing();if(list.role!=="owner")throw denied();
   const members=await this.db.members(id);
   if(newOwnerId===user.id||!members.some(m=>m.user_id===newOwnerId))throw new AppError(400,"Choose an existing other member.","bad_owner");
   const revision=list.owner_revision+1;
   const result=await this.db.batch([
    {sql:`UPDATE lists SET owner_id=?,updated_at=?,owner_revision=owner_revision+1
      WHERE id=? AND owner_id=? AND owner_revision=?
      AND EXISTS(SELECT 1 FROM list_members WHERE list_id=? AND user_id=?)
      AND (SELECT COALESCE(sum(byte_size),0) FROM attachment_usage WHERE owner_id=?)
       + (SELECT COALESCE(sum(byte_size),0) FROM attachment_usage WHERE list_id=?) <= ${storageLimits.ownerBytes}`,
     values:[newOwnerId,now(),id,user.id,list.owner_revision,id,newOwnerId,newOwnerId,id]},
    {sql:`UPDATE list_members SET role='editor' WHERE list_id=? AND user_id=?
      AND EXISTS(SELECT 1 FROM lists WHERE id=? AND owner_id=? AND owner_revision=?)`,
     values:[id,user.id,id,newOwnerId,revision]},
    {sql:`UPDATE list_members SET role='owner' WHERE list_id=? AND user_id=?
      AND EXISTS(SELECT 1 FROM lists WHERE id=? AND owner_id=? AND owner_revision=?)`,
     values:[id,newOwnerId,id,newOwnerId,revision]}
   ]);
   if(result.some(row=>row.meta.changes!==1))
    throw new AppError(409,"List ownership changed. Reload and try again.","ownership_changed");
   return {transferred:true};
  });
 }
 createItem(user:User,listId:string,input:ItemCreate){
  return Effect.map(this.createItemsBatch(user,listId,[input]),({list,items})=>({item:items[0]!,list,shouldNotify:input.notify}));
 }
 createItemsBatch(user:User,listId:string,inputs:ItemCreate[],operationKey?:string,skipExisting=false){
  return effect(async()=>{
   const list=await this.db.list(listId,user.id);
   if(!list)throw missing();if(list.role==="viewer"||list.archived_at)throw denied();
   if(inputs.length===0||inputs.length>30)throw new AppError(400,"Add between 1 and 30 items.","validation_error");
   const ts=now(),ids=inputs.map(()=>uuid());
   const items:Item[]=inputs.map((input,index)=>{
    const rich=richNoteColumns(input.rich,input.note);
    return {
     id:ids[index]!,list_id:listId,creator_id:user.id,creator_name:user.display_name,
     title:input.title,emoji:input.emoji,note:rich.body,rich_content:rich.rich_content,priority:input.priority,
     due_date:input.dueDate,completed_at:null,pinned_at:null,created_at:ts,updated_at:ts,position:0
    };
   });
   // Preserve legacy fingerprints; duplicate policy is part of opt-in requests.
   const fingerprint=operationKey?await hash(JSON.stringify(skipExisting?[listId,inputs,"skip_existing"]:[listId,inputs])):undefined;
   const conflict=()=>new AppError(409,"Operation ID was already used for different items or list.","idempotency_conflict");
   if(operationKey){
    const previous=await this.db.get<{list_id:string;payload_hash:string;response_json:string}>(
     "SELECT list_id,payload_hash,response_json FROM mcp_item_batches WHERE actor_id=? AND operation_key=?",user.id,operationKey);
    if(previous){
     if(previous.list_id!==listId||previous.payload_hash!==fingerprint)throw conflict();
     return {list,items:JSON.parse(previous.response_json) as Item[],replayed:true};
    }
   }
   if(skipExisting&&!operationKey)throw new AppError(400,"Duplicate-safe batches require an operation key.","validation_error");
   const marker=operationKey?uuid():undefined;
   const guard=marker?" WHERE EXISTS (SELECT 1 FROM mcp_item_batches WHERE id=? AND actor_id=?)":"";
   const duplicateGuard=skipExisting?" AND NOT EXISTS (SELECT 1 FROM items WHERE list_id=? AND completed_at IS NULL AND title=? COLLATE NOCASE)":"";
   const batch:Statement[]=[];
   if(marker){
    batch.push({sql:`INSERT OR IGNORE INTO mcp_item_batches(id,actor_id,list_id,operation_key,payload_hash,response_json,created_at)
     SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM list_members m JOIN lists l ON l.id=m.list_id
      WHERE m.user_id=? AND m.list_id=? AND m.role IN ('owner','editor') AND l.archived_at IS NULL)`,
     values:[marker,user.id,listId,operationKey!,fingerprint!,JSON.stringify(items),ts,user.id,listId]});
   }
   for(const [index,input] of inputs.entries()){
    batch.push({sql:`INSERT INTO items(id,list_id,creator_id,title,emoji,note,rich_content,priority,due_date,created_at,updated_at,position)
     ${marker?"SELECT ?,?,?,?,?,?,?,?,?,?,?,?"+guard+duplicateGuard:"VALUES(?,?,?,?,?,?,?,?,?,?,?,?)"}`,
     values:[ids[index]!,listId,user.id,input.title,input.emoji,items[index]!.note,items[index]!.rich_content,input.priority,input.dueDate,ts,ts,0,
      ...(marker?[marker,user.id]:[]),...(skipExisting?[listId,input.title]:[])]});
   }
   // Persist the actual inserted items, not the requested items, in the same transaction.
   if(skipExisting){
    batch.push({sql:`UPDATE mcp_item_batches SET response_json=(SELECT COALESCE(json_group_array(json(j.value)),'[]')
      FROM json_each(mcp_item_batches.response_json) j JOIN items i ON i.id=json_extract(j.value,'$.id'))
      WHERE id=? AND actor_id=?`,values:[marker!,user.id]});
   }
   batch.push({sql:`UPDATE lists SET updated_at=? WHERE id=?${marker?" AND EXISTS (SELECT 1 FROM mcp_item_batches WHERE id=? AND actor_id=?)":""}`,
    values:[ts,listId,...(marker?[marker,user.id]:[])]});
   const written=await this.db.batch(batch);
   if(marker&&written[0]?.meta.changes!==1){
    const previous=await this.db.get<{list_id:string;payload_hash:string;response_json:string}>(
     "SELECT list_id,payload_hash,response_json FROM mcp_item_batches WHERE actor_id=? AND operation_key=?",user.id,operationKey!);
    if(!previous)throw denied();
    if(previous.list_id!==listId||previous.payload_hash!==fingerprint)throw conflict();
    return {list,items:JSON.parse(previous.response_json) as Item[],replayed:true};
   }
   const savedItems=skipExisting?items.filter((_,index)=>written[index+1]?.meta.changes===1):items;
   return {list,items:savedItems,replayed:false};
  });
 }
 updateItem(user:User,id:string,input:ItemPatch){
  return effect(async()=>{
   const item=await this.db.get<Item>("SELECT * FROM items WHERE id=?",id);
   if(!item)throw missing();
   const list=await this.db.list(item.list_id,user.id);
   if(!list)throw missing();if(list.archived_at)throw denied();
   if(list.role==="viewer"){
    // Completion-only access never permits editing wish content, pins or notes.
    if(list.kind!=="wishes"||!list.can_complete||input.completed===undefined||
      Object.keys(input).some(key=>key!=="completed"))throw denied();
    const ts=now();
    const result=await this.db.run(`UPDATE items SET completed_at=CASE WHEN ? THEN COALESCE(completed_at,?) END,
      pinned_at=CASE WHEN ? THEN NULL ELSE pinned_at END,updated_at=?
      WHERE id=? AND EXISTS(SELECT 1 FROM lists l JOIN list_members m ON m.list_id=l.id
       WHERE l.id=items.list_id AND l.kind='wishes' AND l.archived_at IS NULL
       AND m.user_id=? AND m.role='viewer' AND m.can_complete=1)`,
     input.completed?1:0,ts,input.completed?1:0,ts,id,user.id);
    if(result.meta.changes!==1)throw denied();
    await this.db.run("UPDATE lists SET updated_at=? WHERE id=?",ts,item.list_id);
    return (await this.db.get<Item>("SELECT * FROM items WHERE id=?",id))!;
   }
   const rich=editedNoteColumns({body:input.note!==item.note?input.note:undefined,rich:input.rich},
    {body:item.note,rich_content:item.rich_content,cover_url:null});
   const completion=input.completed===undefined?item.completed_at:input.completed?item.completed_at??now():null,ts=now();
   const [updated]=await this.db.batch([
    {sql:"UPDATE items SET title=?,emoji=?,note=?,rich_content=?,priority=?,due_date=?,completed_at=?,pinned_at=CASE WHEN ? THEN NULL ELSE pinned_at END,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM list_members m JOIN lists l ON l.id=m.list_id WHERE m.list_id=items.list_id AND m.user_id=? AND m.role IN ('owner','editor') AND l.archived_at IS NULL)",
     values:[input.title??item.title,input.emoji??item.emoji,rich.body,rich.rich_content,input.priority??item.priority,
      input.dueDate===undefined?item.due_date:input.dueDate,completion,input.completed===true,ts,id,user.id]},
    {sql:"UPDATE lists SET updated_at=? WHERE id=?",values:[ts,item.list_id]}
   ]);
   if(!updated?.meta.changes)throw denied();
   return (await this.db.get<Item>("SELECT * FROM items WHERE id=?",id))!;
  });
 }
 /**
  * One conditional SQL UPDATE enforces the max-3 rule against concurrent D1 requests.
  * A second reader cannot squeeze in a fourth pin between a count and a write.
  */
 setItemPin(user:User,id:string,pinned:boolean){
  return effect(async()=>{
   const item=await this.db.get<Item>("SELECT * FROM items WHERE id=?",id);
   if(!item)throw missing();
   const list=await this.db.list(item.list_id,user.id);
   if(!list)throw missing();
   if(list.role==="viewer"||list.archived_at||list.kind!=="wishes")throw denied();
   if(item.completed_at)throw new AppError(409,"Only pending wishes may be pinned.","already_fulfilled");
   const ts=now();
   const result=await this.db.run(`UPDATE items SET pinned_at=CASE WHEN ?=0 THEN NULL ELSE COALESCE(pinned_at,?) END,updated_at=?
     WHERE id=? AND completed_at IS NULL
     AND EXISTS(SELECT 1 FROM lists l JOIN list_members m ON m.list_id=l.id
       WHERE l.id=items.list_id AND l.kind='wishes' AND l.archived_at IS NULL
       AND m.user_id=? AND m.role IN ('owner','editor'))
     AND (?=0 OR pinned_at IS NOT NULL OR
       (SELECT count(*) FROM items other WHERE other.list_id=items.list_id
         AND other.pinned_at IS NOT NULL AND other.completed_at IS NULL)<3)`,
    pinned,ts,ts,id,user.id,pinned);
   if(result.meta.changes!==1){
    const current=await this.db.get<Item>("SELECT * FROM items WHERE id=?",id);
    if(!current||current.completed_at)throw new AppError(409,"This wish has changed. Reload and try again.","pin_conflict");
    if(pinned && !current.pinned_at)throw new AppError(409,"Unpin one of the three wishes before pinning another.","pin_limit");
    throw new AppError(409,"List permissions changed. Reload and try again.","pin_conflict");
   }
   await this.db.run("UPDATE lists SET updated_at=? WHERE id=?",ts,item.list_id);
   return (await this.db.get<Item>("SELECT * FROM items WHERE id=?",id))!;
  });
 }
 setWishSort(user:User,listId:string,filter:WishFilter,mode:WishSortMode){
  return effect(async()=>{
   const list=await this.db.list(listId,user.id);
   if(!list)throw missing();
   if(list.kind!=="wishes"||list.archived_at)throw denied();
   // Viewers may customize their own ordering, but cannot edit the shared data.
   const result=await this.db.run(`INSERT INTO list_sort_preferences(user_id,list_id,filter,mode)
     SELECT ?,?,?,? FROM lists l JOIN list_members m ON m.list_id=l.id
       WHERE l.id=? AND l.kind='wishes' AND l.archived_at IS NULL AND m.user_id=?
     ON CONFLICT(user_id,list_id,filter) DO UPDATE SET mode=excluded.mode`,
     user.id,listId,filter,mode,listId,user.id);
   if(result.meta.changes!==1)throw new AppError(409,"List permissions changed. Reload and try again.","sort_conflict");
   return {filter,mode};
  });
 }
 deleteItem(user:User,id:string){
  return effect(async()=>{
   const item=await this.db.get<Item>("SELECT * FROM items WHERE id=?",id);
   if(!item)throw missing();
   const list=await this.db.list(item.list_id,user.id);
   if(!list)throw missing();if(list.role==="viewer"||list.archived_at)throw denied();
   const result=await this.db.run("DELETE FROM items WHERE id=? AND EXISTS(SELECT 1 FROM list_members m JOIN lists l ON l.id=m.list_id WHERE m.list_id=items.list_id AND m.user_id=? AND m.role IN ('owner','editor') AND l.archived_at IS NULL)",id,user.id);
   if(!result.meta.changes)throw denied();
   return {deleted:true};
  });
 }
 notesFeed(user:User){return effect(()=>readNotesFeed(this.db,user));}
 createPairedNote(user:User,partnerId:string,input:NoteCreate){return effect(()=>insertPairedNote(this.db,user,partnerId,input));}
 createNote(user:User,listId:string,input:NoteCreate){
  return effect(async()=>{
   const list=await this.db.list(listId,user.id);
   if(!list)throw missing();if(list.role==="viewer"||list.archived_at)throw denied();
   const id=uuid(),ts=now(),rotation=Math.floor(Math.random()*7)-3;
   const rich=richNoteColumns(input.rich,input.body);
   const [created]=await this.db.batch([
    {sql:`INSERT INTO notes(id,list_id,creator_id,title,body,rich_content,cover_url,color,rotation,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (
       SELECT 1 FROM list_members m JOIN lists l ON l.id=m.list_id
       WHERE m.list_id=? AND m.user_id=? AND m.role IN ('owner','editor') AND l.archived_at IS NULL)`,
     values:[id,listId,user.id,input.title,rich.body,rich.rich_content,rich.cover_url,input.color,rotation,ts,ts,listId,user.id]},
    {sql:"UPDATE lists SET updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM notes WHERE id=?)",values:[ts,listId,id]}
   ]);
   if(!created?.meta.changes)throw denied();
   return (await this.db.get<Note>("SELECT * FROM notes WHERE id=?",id))!;
  });
 }
 updateNote(user:User,id:string,input:NotePatch & {expectedRevision:number}){
  return effect(async()=>{
   const shared=await savePairedNote(this.db,user,id,input);
   if(shared)return shared;
   const note=await this.db.get<Note>("SELECT * FROM notes WHERE id=?",id);
   if(!note||!note.list_id)throw missing();
   const list=await this.db.list(note.list_id,user.id);
   if(!list)throw missing();if(list.role==="viewer"||list.archived_at)throw denied();
   const ts=now();
   const rich=editedNoteColumns(input,note);
   const saved=await this.db.run(`UPDATE notes SET title=?,body=?,rich_content=?,cover_url=?,color=?,updated_at=?,revision=revision+1
    WHERE id=? AND revision=?
    AND EXISTS(SELECT 1 FROM list_members m JOIN lists l ON l.id=m.list_id
      WHERE m.list_id=notes.list_id AND m.user_id=? AND m.role IN ('owner','editor') AND l.archived_at IS NULL)`,
    input.title??note.title,rich.body,rich.rich_content,rich.cover_url,input.color??note.color,ts,id,input.expectedRevision,user.id);
   if(saved.meta.changes!==1)throw noteConflict();
   await this.db.run("UPDATE lists SET updated_at=? WHERE id=?",ts,note.list_id);
   return {...(await this.db.get<Note>("SELECT * FROM notes WHERE id=?",id))!,
    scope:"list" as const,partner_id:null,list_name:list.name,can_edit:1};
  });
 }
 deleteNote(user:User,id:string,expectedRevision:number){
  return effect(async()=>{
   const shared=await removePairedNote(this.db,user,id,expectedRevision);
   if(shared)return shared;
   const note=await this.db.get<Note>("SELECT * FROM notes WHERE id=?",id);
   if(!note||!note.list_id)throw missing();
   const list=await this.db.list(note.list_id,user.id);
   if(!list)throw missing();if(list.role==="viewer"||list.archived_at)throw denied();
   const deleted=await this.db.get(`DELETE FROM notes WHERE id=? AND revision=?
     AND EXISTS(SELECT 1 FROM list_members m JOIN lists l ON l.id=m.list_id
      WHERE m.list_id=notes.list_id AND m.user_id=? AND m.role IN ('owner','editor') AND l.archived_at IS NULL) RETURNING id`,
    id,expectedRevision,user.id);
   if(!deleted)throw noteConflict();
   await this.db.run("UPDATE lists SET updated_at=? WHERE id=?",now(),note.list_id);
   return {deleted:true};
  });
 }
 private async invitationList(user:User,listId:string){
  const list=await this.db.list(listId,user.id);
  if(!list)throw missing();
  if(list.role!=="owner"||list.archived_at)throw denied();
  return list;
 }
 inviteGroup(user:User,listId:string,input:z.infer<typeof groupInviteInput>){
  return effect(async()=>{
   const list=await this.invitationList(user,listId);
   const {role,canComplete}=invitationAccess(list.kind,input.role);
   await consumeLimits(this.db,[{key:"invite-group:"+user.id,max:10,windowMs:minutes(60)}],"Too many invitations. Try again later.");
   const targets=[];
   for(const id of await groupRecipients(this.db,user,input.id)){
    try{await consumeLimits(this.db,[{key:`invite-pair:${user.id}:${id}`,max:INVITES_PER_PAIR_DAILY,windowMs:minutes(24*60)}]);targets.push(id);}
    catch(error){if(!(error instanceof AppError&&error.status===429))throw error;}
   }
   const guard="SELECT 1 FROM lists WHERE id=? AND owner_id=? AND owner_revision=? AND archived_at IS NULL";
   const values=[listId,user.id,list.owner_revision];
   const [owner,result]=await this.db.batch([
    {sql:guard,values},
    {sql:`INSERT INTO invitations(id,list_id,inviter_id,invitee_id,role,can_complete,status,created_at)
      SELECT key,?,?,value,?,?,'pending',? FROM json_each(?)
      WHERE EXISTS(${guard}) AND NOT EXISTS(SELECT 1 FROM list_members WHERE list_id=? AND user_id=value)
      ON CONFLICT(list_id,invitee_id) DO UPDATE SET role=excluded.role,can_complete=excluded.can_complete,
       status='pending',inviter_id=excluded.inviter_id,created_at=excluded.created_at WHERE invitations.status<>'pending' RETURNING invitee_id`,
     values:[listId,user.id,role,canComplete,now(),JSON.stringify(Object.fromEntries(targets.map(id=>[uuid(),id]))),...values,listId]}
   ]);
   if(!owner?.results.length)throw denied();
   const recipients=result!.results.map(row=>(row as {invitee_id:string}).invitee_id);
   return {recipients,invited:recipients.length,skipped:targets.length-recipients.length};
  });
 }
 invite(user:User,listId:string,username:string,access?:ShareAccess){
  return effect(async()=>{
   const list=await this.invitationList(user,listId);
   const {role,canComplete}=invitationAccess(list.kind,access);
   const target=await this.db.byUsername(username);
   if(!target)throw new AppError(404,"No account with that username.","user_not_found");
   if(target.id===user.id)throw new AppError(400,"You already own this list.","self_invite");
   if((await this.db.members(listId)).some(m=>m.user_id===target.id))
    throw new AppError(409,"This person is already a member.","already_member");
   await consumeLimits(this.db,[
    {key:"invite:"+user.id,max:30,windowMs:minutes(60)},
    {key:`invite-pair:${user.id}:${target.id}`,max:INVITES_PER_PAIR_DAILY,windowMs:minutes(24*60)}
   ],"Too many invitations. Try again later.");
   const invited=await this.db.run(`INSERT INTO invitations(id,list_id,inviter_id,invitee_id,role,can_complete,status,created_at)
     SELECT ?,?,?,?,?,?,'pending',? WHERE EXISTS(SELECT 1 FROM lists WHERE id=? AND owner_id=? AND owner_revision=? AND archived_at IS NULL)
     AND NOT EXISTS(SELECT 1 FROM list_members WHERE list_id=? AND user_id=?)
     ON CONFLICT(list_id,invitee_id) DO UPDATE SET role=excluded.role,can_complete=excluded.can_complete,
       status='pending',inviter_id=excluded.inviter_id,created_at=excluded.created_at`,
    uuid(),listId,user.id,target.id,role,canComplete,now(),listId,user.id,list.owner_revision,listId,target.id);
   if(invited.meta.changes!==1)throw new AppError(409,"List membership changed. Reload and try again.","membership_changed");
   return {invited:target.username};
  });
 }
 cancelInvite(user:User,id:string){
  return effect(async()=>{
   const result=await this.db.run(`UPDATE invitations SET status='revoked' WHERE id=? AND status='pending'
     AND EXISTS(SELECT 1 FROM lists WHERE id=invitations.list_id AND owner_id=?)`,id,user.id);
   if(result.meta.changes!==1)throw missing();
   return {cancelled:true};
  });
 }
 respondInvite(user:User,id:string,accept:boolean){
  return effect(async()=>{
   const inv=await this.db.get<{list_id:string,invitee_id:string,role:"viewer"|"editor",can_complete:number,status:string}>("SELECT * FROM invitations WHERE id=?",id);
   if(!inv || inv.invitee_id!==user.id || inv.status!=="pending")throw missing();
   if(accept) {
    const result=await this.db.batch([
     {sql:`INSERT OR IGNORE INTO list_members(list_id,user_id,role,can_complete,joined_at)
      SELECT list_id,invitee_id,role,can_complete,? FROM invitations WHERE id=? AND invitee_id=? AND status='pending'
       AND EXISTS(SELECT 1 FROM lists WHERE id=invitations.list_id AND owner_id=invitations.inviter_id AND archived_at IS NULL)`,
      values:[now(),id,user.id]},
     {sql:"UPDATE invitations SET status='accepted' WHERE id=? AND invitee_id=? AND status='pending' AND EXISTS(SELECT 1 FROM lists WHERE id=invitations.list_id AND owner_id=invitations.inviter_id AND archived_at IS NULL)",values:[id,user.id]}
    ]);
    if(result[1]?.meta.changes!==1)throw new AppError(409,"Invitation changed. Reload and try again.","invitation_changed");
   } else {
    const result=await this.db.run("UPDATE invitations SET status='declined' WHERE id=? AND invitee_id=? AND status='pending'",id,user.id);
    if(result.meta.changes!==1)throw new AppError(409,"Invitation changed. Reload and try again.","invitation_changed");
   }
   return {accepted:accept};
  });
 }
 removeMember(user:User,listId:string,targetId:string){
  return effect(async()=>{
   const list=await this.db.list(listId,user.id);
   if(!list)throw missing();if(list.role!=="owner"||targetId===user.id)throw denied();
   const result=await this.db.run(`DELETE FROM list_members WHERE list_id=? AND user_id=? AND role<>'owner'
     AND EXISTS(SELECT 1 FROM lists WHERE id=? AND owner_id=?)`,listId,targetId,listId,user.id);
   if(result.meta.changes!==1)throw new AppError(409,"List membership changed. Reload and try again.","membership_changed");
   return {removed:true};
  });
 }
 updateMemberAccess(user:User,listId:string,targetId:string,access:ShareAccess){
  return effect(async()=>{
   const list=await this.db.list(listId,user.id);
   if(!list)throw missing();if(list.role!=="owner"||targetId===user.id)throw denied();
   if(access==="completer"&&list.kind!=="wishes")throw new AppError(400,"Completion-only access is for wishlists.","invalid_permission");
   const {role,canComplete}=storedAccess(access);
   const result=await this.db.run(`UPDATE list_members SET role=?,can_complete=? WHERE list_id=? AND user_id=?
     AND role<>'owner' AND EXISTS(SELECT 1 FROM lists WHERE id=? AND owner_id=?)`,
    role,canComplete,listId,targetId,listId,user.id);
   if(result.meta.changes!==1)throw new AppError(409,"List membership changed. Reload and try again.","membership_changed");
   return {updated:true};
  });
 }
 updatePreferences(user:User,input:Preferences){
  return effect(async()=>{
   await this.db.run(`UPDATE users SET theme=COALESCE(?,theme),locale=COALESCE(?,locale),
     accent=COALESCE(?,accent),display_name=COALESCE(?,display_name),
     notify_new_wishes=COALESCE(?,notify_new_wishes) WHERE id=?`,
    input.theme??null,input.locale??null,input.accent??null,input.displayName??null,input.notifyNewWishes??null,user.id);
   return (await this.db.user(user.id))!;
  });
 }
}
