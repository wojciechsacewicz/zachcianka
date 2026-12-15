import { Buffer } from "node:buffer";
import { MAX_IMAGE_BYTES, cleanImage } from "./attachments.js";
import { readBody } from "./http.js";
import * as Effect from "effect/Effect";
import { z } from "zod";
import { AppError, hash } from "./security.js";
import { Store, now, storageLimits, uuid, type User } from "./storage.js";

export type Notification = {
 id:string;sender_id:string;recipient_id:string;sender_name:string;sender_username:string;
 icon:string;image_type:string|null;title:string;message:string;redirect_url:string|null;created_at:string;read_at:string|null;
};
export type Recipient={id:string;username:string;display_name:string};

function hasUnsafeUrlCharacters(value:string){
 return value.includes("\\")||[...value].some(character=>{
  const code=character.charCodeAt(0);
  return code<32||code===127;
 });
}

const safeRedirect=z.string().trim().min(1).max(2048).refine(value=>{
 // Accept absolute HTTPS URLs or safe app-relative paths only. Never accept network-path URLs.
 if(value.startsWith("/")&&!value.startsWith("//")&&!hasUnsafeUrlCharacters(value)){
  try{return new URL(value,"https://zachcianka.invalid").origin==="https://zachcianka.invalid";}
  catch{return false;}
 }
 try{
  const url=new URL(value);
  return url.protocol==="https:"&&!url.username&&!url.password&&!hasUnsafeUrlCharacters(value);
 }catch{return false;}
},"Use a local /path or an HTTPS URL without credentials.");

const encodedLimit=4*Math.ceil(MAX_IMAGE_BYTES/3);
export async function readNotification(request:Request){
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
  throw new AppError(415,"Use JSON.","unsupported_media_type");
 const body=await readBody(request,encodedLimit+65536);
 try{return JSON.parse(body) as unknown;}
 catch{throw new AppError(400,"Invalid JSON.","invalid_json");}
}

export const notificationInput=z.object({
 recipientUsername:z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_-]+$/),
 title:z.string().trim().min(1).max(120),
 message:z.string().trim().min(1).max(2000),
 icon:z.enum(["message", "heart", "gift", "cart", "bell", "star", "calendar", "check", "coffee", "home", "custom"]).optional(),
 iconImage:z.object({mime_type:z.enum(["image/jpeg","image/webp"]),data:z.string().min(1).max(32768)}).strict().optional(),
 image:z.object({
  mime_type:z.enum(["image/jpeg","image/webp"]),
  data:z.string().min(1).max(encodedLimit)
 }).strict().optional(),
 redirectUrl:safeRedirect.nullable().optional(),
 idempotencyKey:z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional()
}).strict();
export type SendNotification=z.infer<typeof notificationInput>;

const forbidden=()=>new AppError(403,"Choose a friend or someone on an active shared list.","forbidden");
const notFound=()=>new AppError(404,"Notification not found.","not_found");

function effect<A>(operation:()=>Promise<A>){
 return Effect.tryPromise({
  try:operation,
  catch:(cause)=>cause instanceof AppError?cause:new AppError(500,"Notification operation failed.","database_error")
 });
}

const selection=(extra="")=>`SELECT ${extra}n.id,n.sender_id,n.recipient_id,n.title,n.message,n.redirect_url,n.icon,
 a.content_type AS image_type,n.created_at,n.read_at,u.display_name AS sender_name,u.username AS sender_username
 FROM notifications n JOIN users u ON u.id=n.sender_id LEFT JOIN notification_images a ON a.notification_id=n.id`;

const notificationFields=selection();

export class NotificationsService {
 constructor(private readonly db:Store){}

 recipients(user:User){
  return effect(()=>this.db.all<Recipient>(`SELECT u.id,u.username,u.display_name
   FROM users u JOIN social_contacts c ON c.peer_id=u.id WHERE c.user_id=?
   ORDER BY u.display_name COLLATE NOCASE`,user.id));
 }

 send(user:User,input:SendNotification){
  return effect(async()=>{
   const recipient=await this.db.get<Recipient>(`SELECT u.id,u.username,u.display_name
    FROM users u JOIN social_contacts c ON c.peer_id=u.id WHERE u.username=? COLLATE NOCASE AND c.user_id=?`,
    input.recipientUsername,user.id);
   if(!recipient)throw forbidden();
   const redirect=input.redirectUrl??null;
   const stamp=now();
   const image=input.image;
   const raw=image?Buffer.from(image.data,"base64"):null;
   if(image&&raw&&raw.toString("base64")!==image.data)throw new AppError(400,"Invalid base64 image.","invalid_image");
   const bytes=image&&raw?cleanImage(raw,image.mime_type).bytes:null;
   const icon=input.icon??"message",custom=input.iconImage;
   if((icon==="custom")!==!!custom)throw new AppError(400,"Custom icons need a square image.","invalid_icon");
   const rawIcon=custom?Buffer.from(custom.data,"base64"):null;
   let iconBytes:Uint8Array|null=null;
   if(custom&&rawIcon){
    const cleaned=cleanImage(rawIcon,custom.mime_type);
    if(cleaned.width!==cleaned.height||cleaned.width>128||rawIcon.length>24576||rawIcon.toString("base64")!==custom.data)
     throw new AppError(400,"Use a square icon up to 128px and 24 KiB.","invalid_icon");
    iconBytes=cleaned.bytes;
   }
   const iconDigest=custom?await hash(custom.data):null;
   const digest=image?await hash(image.data):null;
   const payload=[user.id,recipient.id,input.title,input.message,redirect,stamp.slice(0,10)];
   if(digest)payload.push(digest);
   if(icon!=="message")payload.push(icon,iconDigest);
   const key=input.idempotencyKey?"client:"+input.idempotencyKey:"auto:"+await hash(JSON.stringify(payload));
   const id=uuid(),size=(bytes?.length??0)+(iconBytes?.length??0);
   const since=new Date(Date.now()-3600000).toISOString();
   const [result]=await this.db.batch([{
    sql:`INSERT OR IGNORE INTO notifications
    (id,sender_id,recipient_id,title,message,redirect_url,idempotency_key,created_at,icon)
    SELECT ?,?,?,?,?,?,?,?,? WHERE
    EXISTS (SELECT 1 FROM social_contacts WHERE user_id=? AND peer_id=?)
    AND (SELECT COUNT(*) FROM notifications WHERE sender_id=? AND created_at>?) < 30
    AND (?=0 OR (
     (SELECT coalesce(sum(byte_size),0) FROM attachment_usage WHERE owner_id=?)+?<=${storageLimits.ownerBytes}
     AND (SELECT coalesce(sum(byte_size),0) FROM attachment_usage)+?<=${storageLimits.totalBytes}))`,
    values:[id,user.id,recipient.id,input.title,input.message,redirect,key,stamp,icon,
     user.id,recipient.id,user.id,since,size,user.id,size,size]
   },...(image&&bytes?[{
    sql:`INSERT INTO notification_images(notification_id,content_type,byte_size,digest,bytes)
     SELECT id,?,?,?,? FROM notifications WHERE id=?`,
    values:[image.mime_type,bytes.length,digest,bytes,id]
   }]:[]),...(custom&&iconBytes?[{
    sql:`INSERT INTO notification_icons(notification_id,content_type,byte_size,digest,bytes)
     SELECT id,?,?,?,? FROM notifications WHERE id=?`,
    values:[custom.mime_type,iconBytes.length,iconDigest,iconBytes,id]
   }]:[])]);
   if(result?.meta.changes!==1){
    const existing=await this.db.get<Notification&{digest:string|null;icon_digest:string|null}>(
     selection("a.digest,(SELECT digest FROM notification_icons WHERE notification_id=n.id) AS icon_digest, ")+" WHERE n.sender_id=? AND n.idempotency_key=?",user.id,key);
    if(existing){
     const {digest:previous,icon_digest,...notification}=existing;
     if(previous!==digest||notification.icon!==icon||icon_digest!==iconDigest||notification.recipient_id!==recipient.id||notification.title!==input.title||
      notification.message!==input.message||notification.redirect_url!==redirect)
      throw new AppError(409,"Idempotency key was used for a different notification.","idempotency_conflict");
     return {notification,created:false};
    }
    const valid=await this.db.get<{ok:number}>(`SELECT 1 AS ok FROM social_contacts WHERE user_id=? AND peer_id=?`,user.id,recipient.id);
    if(!valid)throw forbidden();
    if(size&&!await this.db.get("SELECT 1 FROM notifications WHERE sender_id=? AND created_at>? LIMIT 1 OFFSET 29",user.id,since))
     throw new AppError(409,"Image storage limit reached.","attachment_limit");
    throw new AppError(429,"Notification limit reached (30 per hour). Try later.","rate_limited");
   }
   const saved=await this.db.get<Notification>(notificationFields+" WHERE n.id=? AND n.recipient_id=?",id,recipient.id);
   if(!saved)throw new AppError(500,"Saved notification missing.","database_error");
   return {notification:saved,created:true};
  });
 }

 inbox(user:User,limit:number,cursor?:string){
  return effect(async()=>{
   let boundary:{created_at:string;id:string}|undefined;
   if(cursor){
    boundary=await this.db.get<{created_at:string;id:string}>(
     "SELECT created_at,id FROM notifications WHERE id=? AND recipient_id=?",cursor,user.id);
    if(!boundary)throw new AppError(400,"Invalid inbox cursor.","invalid_cursor");
   }
   const rows=await this.db.all<Notification>(notificationFields+` WHERE n.recipient_id=?
    ${boundary?"AND (n.created_at < ? OR (n.created_at = ? AND n.id < ?))":""}
    ORDER BY n.created_at DESC,n.id DESC LIMIT ?`,
    user.id,...(boundary?[boundary.created_at,boundary.created_at,boundary.id]:[]),limit+1);
   const unread=await this.db.get<{count:number}>("SELECT count(*) AS count FROM notifications WHERE recipient_id=? AND read_at IS NULL",user.id);
   return {notifications:rows.slice(0,limit),nextCursor:rows.length>limit?rows[limit-1]?.id??null:null,unread:unread?.count??0};
  });
 }

 detail(user:User,id:string){
  return effect(async()=>{
   const notification=await this.db.get<Notification>(notificationFields+" WHERE n.id=? AND n.recipient_id=?",id,user.id);
   if(!notification)throw notFound();
   return notification;
  });
 }

 image(user:User,id:string,kind:"image"|"icon"="image"){
  return effect(async()=>{
   const row=await this.db.get<{content_type:string;bytes:number[]}>(`SELECT a.content_type,a.bytes
    FROM ${kind==="icon"?"notification_icons":"notification_images"} a JOIN notifications n ON n.id=a.notification_id
    WHERE n.id=? AND n.recipient_id=?`,id,user.id);
   if(!row)throw notFound();
   return {contentType:row.content_type,bytes:new Uint8Array(row.bytes)};
  });
 }

 markRead(user:User,id:string){
  return effect(async()=>{
   const result=await this.db.run("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND recipient_id=?",now(),id,user.id);
   if(result.meta.changes!==1)throw notFound();
   const notification=await this.db.get<Notification>(notificationFields+" WHERE n.id=? AND n.recipient_id=?",id,user.id);
   if(!notification)throw notFound();
   return notification;
  });
 }
}
