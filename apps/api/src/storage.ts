import type { D1Database, D1Result, D1PreparedStatement } from "@cloudflare/workers-types";

/** All data lives in the Cloudflare D1 binding. No filesystem or Node runtime. */
export type User = { id:string; username:string; display_name:string; avatar:string|null; bio:string; password_hash:string; theme:"light"|"dark"|"system"; locale:"pl"|"en"|"system"; accent:string; notify_new_wishes:number; created_at:string };
export type List = {id:string;accent:string|null;owner_id:string;owner_revision:number;owner_name:string;name:string;kind:"wishes"|"shopping"|"checklist";emoji:string;archived_at:string|null;created_at:string;updated_at:string;role:"owner"|"editor"|"viewer";can_complete:number;item_count:number;done_count:number};
export type Item = {id:string;list_id:string;creator_id:string;creator_name:string;title:string;emoji:string;note:string;rich_content:string|null;priority:number;due_date:string|null;completed_at:string|null;pinned_at:string|null;created_at:string;updated_at:string;position:number};
export type Note = {id:string;list_id:string|null;creator_id:string;title:string;body:string;rich_content:string|null;cover_url:string|null;color:"yellow"|"pink"|"blue"|"green"|"lilac";rotation:number;revision:number;created_at:string;updated_at:string;scope?:"shared"|"list";partner_id?:string|null;list_name?:string|null;can_edit?:number};
export type Invitation = {id:string;list_id:string;list_name:string;inviter_id:string;inviter_name:string;invitee_id:string;role:"editor"|"viewer";can_complete:number;status:string;created_at:string};
export type PendingInvite = {id:string;role:"editor"|"viewer";username:string;display_name:string};
export type Member = {user_id:string;username:string;display_name:string;role:"owner"|"editor"|"viewer";can_complete:number};
export type OAuthClient = {id:string;client_name:string;redirect_uris:string};
export type OAuthGrant = {client_id:string;user_id:string;redirect_uri:string;code_challenge:string;scope:string;resource:string;expires_at:string;used_at:string|null};
export type OAuthToken = {family_id:string;access_hash:string;refresh_hash:string;client_id:string;user_id:string;scope:string;resource:string;expires_at:string;refresh_expires_at:string;revoked_at:string|null};
export type Attachment = {id:string;item_id:string;content_type:"image/jpeg"|"image/webp";byte_size:number;width:number;height:number;created_at:string};
export type NoteAttachment = Omit<Attachment,"item_id">&{note_id:string};
export type Value = string|number|null|boolean|ArrayBuffer|Uint8Array;
export type Statement = {sql:string;values?:Value[]};
export const now = () => new Date().toISOString();
export const storageLimits = { ownerBytes: 15 * 1024 * 1024, totalBytes: 300 * 1024 * 1024 };
export const uuid = () => crypto.randomUUID();
function normalize(value: Value):string|number|null|ArrayBuffer|Uint8Array {return typeof value==="boolean"?(value?1:0):value;}

export class Store {
  constructor(readonly db:D1Database){}
  prepare(statement:Statement):D1PreparedStatement {
    return this.db.prepare(statement.sql).bind(...(statement.values??[]).map(normalize));
  }
  run(sql:string,...values:Value[]) {
    return this.prepare({sql,values}).run();
  }
  async get<T>(sql:string,...values:Value[]):Promise<T|undefined> {
    return (await this.prepare({sql,values}).first<T>()) ?? undefined;
  }
  async all<T>(sql:string,...values:Value[]):Promise<T[]> {
    const result=await this.prepare({sql,values}).all<T>();
    return result.results??[];
  }
  /** D1 batch is transactional. If one statement fails, none is committed. */
  batch(statements:Statement[]):Promise<D1Result[]> {
    return this.db.batch(statements.map(item=>this.prepare(item)));
  }
  user(id:string) {return this.get<User>("SELECT * FROM users WHERE id=?",id);}
  byUsername(username:string) {return this.get<User>("SELECT * FROM users WHERE username=? COLLATE NOCASE",username);}
  list(id:string,userId:string) {
    return this.get<List>(`SELECT l.*,u.display_name AS owner_name,m.role,m.can_complete,
      (SELECT count(*) FROM items i WHERE i.list_id=l.id) AS item_count,
      (SELECT count(*) FROM items i WHERE i.list_id=l.id AND i.completed_at IS NOT NULL) AS done_count
      FROM lists l JOIN users u ON u.id=l.owner_id
      JOIN list_members m ON m.list_id=l.id AND m.user_id=? WHERE l.id=?`,userId,id);
  }
  lists(userId:string) {
    return this.all<List>(`SELECT l.*,u.display_name AS owner_name,m.role,m.can_complete,
      (SELECT count(*) FROM items i WHERE i.list_id=l.id) AS item_count,
      (SELECT count(*) FROM items i WHERE i.list_id=l.id AND i.completed_at IS NOT NULL) AS done_count
      FROM lists l JOIN users u ON u.id=l.owner_id
      JOIN list_members m ON m.list_id=l.id AND m.user_id=?
      ORDER BY (l.archived_at IS NOT NULL),l.updated_at DESC`,userId);
  }
  items(listId:string) {
    return this.all<Item>(`SELECT i.*,u.display_name AS creator_name FROM items i
      JOIN users u ON i.creator_id=u.id WHERE i.list_id=?
      ORDER BY (i.completed_at IS NOT NULL),i.position ASC,i.created_at DESC`,listId);
  }
  members(listId:string) {
    return this.all<Member>(`SELECT m.user_id,m.role,m.can_complete,u.username,u.display_name FROM list_members m
      JOIN users u ON u.id=m.user_id WHERE m.list_id=?
      ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END,u.display_name`,listId);
  }
  invitations(userId:string) {
    return this.all<Invitation>(`SELECT inv.*,l.name AS list_name,u.display_name AS inviter_name
      FROM invitations inv JOIN lists l ON l.id=inv.list_id JOIN users u ON u.id=inv.inviter_id
      WHERE inv.invitee_id=? AND inv.status='pending' ORDER BY inv.created_at DESC`,userId);
  }
}
