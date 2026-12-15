import { AppError } from "./security.js";
import { now, type Store, type User, type Value, type Item, type Attachment, type List } from "./storage.js";

export type ItemSearch={
 list_id?:string;list_kind?:List["kind"];query?:string;
 status:"pending"|"completed"|"all";include_archived:boolean;limit:number;cursor?:string;
};
type ItemSummary=Pick<Item,"id"|"list_id"|"title"|"emoji"|"priority"|"due_date"|"completed_at"|"pinned_at"|"updated_at">&{
 list_name:string;kind:List["kind"];role:List["role"];can_complete:number;
};

export async function searchItems(db:Store,user:User,input:ItemSearch){
 const filters=["m.user_id=?"],values:Value[]=[user.id];
 if(!input.include_archived)filters.push("l.archived_at IS NULL");
 if(input.list_id){filters.push("l.id=?");values.push(input.list_id);}
 if(input.list_kind){filters.push("l.kind=?");values.push(input.list_kind);}
 if(input.query){
  filters.push("(instr(lower(i.title),lower(?))>0 OR instr(lower(i.note),lower(?))>0)");
  values.push(input.query,input.query);
 }
 if(input.status!=="all")filters.push(input.status==="pending"?"i.completed_at IS NULL":"i.completed_at IS NOT NULL");
 if(input.cursor){filters.push("i.id>?");values.push(input.cursor);}
 const rows=await db.all<ItemSummary>(`SELECT i.id,i.list_id,i.title,i.emoji,i.priority,i.due_date,
   i.completed_at,i.pinned_at,i.updated_at,l.name AS list_name,l.kind,m.role,m.can_complete
   FROM items i JOIN lists l ON l.id=i.list_id JOIN list_members m ON m.list_id=l.id
   WHERE ${filters.join(" AND ")} ORDER BY i.id LIMIT ?`,...values,input.limit+1);
 const items=rows.slice(0,input.limit);
 return {items,nextCursor:rows.length>input.limit?items.at(-1)?.id??null:null};
}

export async function readItem(db:Store,user:User,id:string){
 const item=await db.get<Item&{attachments:string;list_name:string;kind:List["kind"];role:List["role"];can_complete:number}>(
  `SELECT i.*,u.display_name AS creator_name,l.name AS list_name,l.kind,m.role,m.can_complete,
    (SELECT json_group_array(json_object('id',a.id,'item_id',a.item_id,'content_type',a.content_type,
      'byte_size',a.byte_size,'width',a.width,'height',a.height,'created_at',a.created_at) ORDER BY a.created_at,a.id)
     FROM attachments a WHERE a.item_id=i.id) AS attachments
   FROM items i JOIN lists l ON l.id=i.list_id JOIN list_members m ON m.list_id=l.id
   JOIN users u ON u.id=i.creator_id WHERE i.id=? AND m.user_id=?`,id,user.id);
 if(!item)throw new AppError(404,"Item not found or not shared with you.","not_found");
 return {...item,attachments:JSON.parse(item.attachments) as Attachment[]};
}

export type BulkPatch={title?:string;emoji?:string;note?:string;priority?:number;dueDate?:string|null;completed?:boolean};
export type BulkMutation={type:"update";changes:BulkPatch}|{type:"delete"}|{type:"move";destination:string};

/** SQL materializes the authorized set in the mutation itself. Either every requested
 * item is eligible, or nothing is changed, including when permissions change concurrently.
 * Both the list timestamps and item mutation are one D1 transaction. */
export async function mutateItems(db:Store,user:User,ids:string[],action:BulkMutation){
 if(ids.length<1||ids.length>30||new Set(ids).size!==ids.length)
  throw new AppError(400,"Provide 1–30 distinct item IDs.","validation_error");
 const completionOnly=action.type==="update"&&Object.keys(action.changes).length===1&&action.changes.completed!==undefined;
 const permission=completionOnly
  ?" (m.role IN ('owner','editor') OR (m.role='viewer' AND m.can_complete=1 AND l.kind='wishes'))"
  :" m.role IN ('owner','editor')";
 const values:Value[]=[...ids,user.id];
 let destinationGuard="";
 if(action.type==="move"){
  // Moving attached items between owners could exceed the destination owner's media quota.
  // Same-kind moves without that quota transfer are supported; no silent conversion or data loss.
  destinationGuard=` AND EXISTS(SELECT 1 FROM lists dest JOIN list_members dm ON dm.list_id=dest.id
   WHERE dest.id=? AND dm.user_id=? AND dm.role IN ('owner','editor') AND dest.archived_at IS NULL
   AND dest.kind=l.kind AND (dest.owner_id=l.owner_id OR NOT EXISTS(SELECT 1 FROM attachments a WHERE a.item_id=i.id)))`;
  values.push(action.destination,user.id);
 }
 const eligible=`WITH eligible AS MATERIALIZED (
  SELECT i.id,i.list_id FROM items i JOIN lists l ON l.id=i.list_id
  JOIN list_members m ON m.list_id=l.id WHERE i.id IN (${ids.map(()=>"?").join(",")})
  AND m.user_id=? AND l.archived_at IS NULL AND ${permission}${destinationGuard})`;
 const gate="(SELECT COUNT(*) FROM eligible)=?";
 const where=` WHERE id IN (SELECT id FROM eligible) AND ${gate}`;
 const timestamp=now();
 let mutation:string;
 const params:Value[]=[];
 if(action.type==="delete")mutation="DELETE FROM items";
 else if(action.type==="move"){
  mutation="UPDATE items SET pinned_at=CASE WHEN list_id=? THEN pinned_at ELSE NULL END,position=CASE WHEN list_id=? THEN position ELSE 0 END,list_id=?,updated_at=?";
  params.push(action.destination,action.destination,action.destination,timestamp);
 }else{
  const changes=action.changes,sets:string[]=[];
  if(changes.title!==undefined){sets.push("title=?");params.push(changes.title);}
  if(changes.emoji!==undefined){sets.push("emoji=?");params.push(changes.emoji);}
  if(changes.priority!==undefined){sets.push("priority=?");params.push(changes.priority);}
  if(changes.dueDate!==undefined){sets.push("due_date=?");params.push(changes.dueDate);}
  if(changes.note!==undefined){
   sets.push("rich_content=CASE WHEN note=? THEN rich_content ELSE NULL END","note=?");
   params.push(changes.note,changes.note);
  }
  if(changes.completed!==undefined){
   sets.push(changes.completed?"completed_at=COALESCE(completed_at,?)":"completed_at=NULL");
   if(changes.completed){params.push(timestamp);sets.push("pinned_at=NULL");}
  }
  if(!sets.length)throw new AppError(400,"Provide at least one changed field.","validation_error");
  sets.push("updated_at=?");params.push(timestamp);
  mutation="UPDATE items SET "+sets.join(",");
 }
 const listTargets=action.type==="move"?"SELECT list_id FROM eligible UNION SELECT ?":"SELECT list_id FROM eligible";
 const result=await db.batch([
  {sql:`${eligible} UPDATE lists SET updated_at=? WHERE id IN (${listTargets}) AND ${gate}`,
   values:[...values,timestamp,...(action.type==="move"?[action.destination]:[]),ids.length]},
  {sql:`${eligible} ${mutation}${where} RETURNING id,list_id`,values:[...values,...params,ids.length]}
 ]);
 // Cascaded attachment deletes may inflate D1 meta.changes; count the target rows.
 if(result[1]?.results?.length!==ids.length)
  throw new AppError(409,"Batch rejected; nothing changed. Check item access, active lists, destination kind and attachment ownership.","batch_conflict");
 const lists=new Set(result[1].results.map(row=>(row as {list_id:string}).list_id));
 return {ok:true,count:ids.length,item_ids:ids,commonList:lists.size===1?[...lists][0]:undefined};
}
