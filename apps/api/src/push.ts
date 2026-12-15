import type { D1Database } from "@cloudflare/workers-types";
import { sendPushNotification, WebPushError } from "@mmmike/web-push/send";
import { hash } from "./security.js";
import { Store, now } from "./storage.js";

export interface Env {
 DB:D1Database;
 VAPID_PUBLIC_KEY?:string;
 VAPID_PRIVATE_KEY?:string;
 VAPID_SUBJECT?:string;
}
export type PushSubscriptionInput={
 endpoint:string;
 expirationTime?:number|null;
 keys:{p256dh:string;auth:string};
};
export function pushReady(env:Env):env is Required<Env>{return Boolean(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT);}
function validate(sub:PushSubscriptionInput){
 if(!sub ||typeof sub.endpoint!=="string"||sub.endpoint.length>2200||!sub.keys?.p256dh||!sub.keys?.auth)throw Error("Invalid subscription");
 const url=new URL(sub.endpoint);
 if(url.protocol!=="https:"||url.username||url.password||url.port||url.hash)throw Error("Invalid push URL");
 const host=url.hostname.toLowerCase();
 if(!["push.apple.com","web.push.apple.com","fcm.googleapis.com","updates.push.services.mozilla.com"].some(v=>host===v||host.endsWith("."+v)))throw Error("Unsupported push provider");
 if(sub.keys.auth.length>100||sub.keys.p256dh.length>200)throw Error("Invalid push keys");
}
export async function saveSubscription(db:Store,userId:string,sub:PushSubscriptionInput){
 validate(sub);
 await db.run(`INSERT INTO push_subscriptions(endpoint_hash,user_id,subscription_json,created_at)
  VALUES(?,?,?,?) ON CONFLICT(endpoint_hash) DO UPDATE SET
  user_id=excluded.user_id,subscription_json=excluded.subscription_json
  WHERE push_subscriptions.user_id=excluded.user_id
   OR json_extract(push_subscriptions.subscription_json,'$.keys.p256dh')=json_extract(excluded.subscription_json,'$.keys.p256dh')`,
  await hash(sub.endpoint),userId,JSON.stringify(sub),now());
 await db.run(`DELETE FROM push_subscriptions WHERE user_id=? AND endpoint_hash NOT IN
  (SELECT endpoint_hash FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT 20)`,userId,userId);
}
export async function removeSubscription(db:Store,userId:string,endpoint:string){
 await db.run("DELETE FROM push_subscriptions WHERE user_id=? AND endpoint_hash=?",userId,await hash(endpoint));
}
export type Payload={title:string;body:string;url:string;icon?:string;tag?:string};
export function messagePayload(sender:{display_name:string},message:{id:string;title:string;message:string;icon:string|null}):Payload{
 return {title:`${sender.display_name}: ${message.title}`,body:message.message,icon:message.icon??undefined,
  url:`/?notification=${message.id}&open=1`,tag:`message-${message.id}`};
}
export type PushResult={sent:number;disabled:boolean;attempted:number;failed:number};
export type PushDelivery=(ids:string[],payload:Payload)=>Promise<PushResult>;

export function pushReport(result:PushResult){
 return {status:result.disabled?"not_configured":result.sent>0?"accepted_by_push_service":result.attempted===0?"no_subscriptions":"delivery_failed",
  accepted:result.sent,attempted:result.attempted,failed:result.failed,
  delivered:false,detail:"Push acceptance is not a device delivery receipt."};
}
function fitPush(payload:Payload){
 const encoder=new TextEncoder();
 if(encoder.encode(JSON.stringify(payload)).length<=3800)return payload;
 const chars=Array.from(payload.body);
 let lo=0,hi=chars.length;
 while(lo<hi){
  const mid=Math.ceil((lo+hi)/2);
  if(encoder.encode(JSON.stringify({...payload,body:chars.slice(0,mid).join("")+"…"})).length<=3800)lo=mid;
  else hi=mid-1;
 }
 return {...payload,body:chars.slice(0,lo).join("")+"…"};
}
export async function notifyUsers(db:Store,env:Env,userIds:string[],payload:Payload){
 if(!pushReady(env)||userIds.length===0)return {sent:0,disabled:!pushReady(env),attempted:0,failed:0};
 let sent=0,attempted=0,failed=0;
 const records=await db.all<{endpoint_hash:string;subscription_json:string}>(
  "SELECT endpoint_hash,subscription_json FROM push_subscriptions WHERE user_id IN (SELECT value FROM json_each(?))",
  JSON.stringify(userIds));
 const alert=fitPush(payload);
 for(let start=0;start<records.length;start+=5){
  const window=records.slice(start,start+5);
  await Promise.all(window.map(async record=>{
   attempted++;
   try {
    const sub=JSON.parse(record.subscription_json) as PushSubscriptionInput;
    const delivered=await sendPushNotification(sub,alert,{
     publicKey:env.VAPID_PUBLIC_KEY,
     privateKey:env.VAPID_PRIVATE_KEY,
     subject:env.VAPID_SUBJECT
    },{ttl:86400});
    if(delivered){
     await db.run("UPDATE push_subscriptions SET last_used_at=? WHERE endpoint_hash=?",now(),record.endpoint_hash);
     sent++;
    } else {
     failed++;
     await db.run("DELETE FROM push_subscriptions WHERE endpoint_hash=?",record.endpoint_hash);
    }
   }catch(error){
    failed++;
    if(error instanceof WebPushError&&(error.statusCode===404||error.statusCode===410))
     await db.run("DELETE FROM push_subscriptions WHERE endpoint_hash=?",record.endpoint_hash);
    else console.warn("Push delivery failed",error instanceof WebPushError?error.statusCode:"network");
   }
  }));
 }
 return {sent,disabled:false,attempted,failed};
}
export async function notifyList(db:Store,env:Env,listId:string,actorId:string,payload:Payload,delivery?:PushDelivery){
 const members=await db.all<{user_id:string}>("SELECT user_id FROM list_members WHERE list_id=? AND user_id<>?",listId,actorId);
 const users=delivery??((ids:string[],value:Payload)=>notifyUsers(db,env,ids,value));
 return users(members.map(v=>v.user_id),payload);
}

/** One shared Web Push orchestration path for REST, MCP and direct messages. */
export function createPushGateway(db:Store,env:Env,delivery?:PushDelivery){
 const users=delivery??((ids:string[],payload:Payload)=>notifyUsers(db,env,ids,payload));
 const list=(listId:string,actorId:string,payload:Payload)=>notifyList(db,env,listId,actorId,payload,users);
 return {
  users,list,
  addedItems:async(
   actor:{id:string;display_name:string},selected:{id:string;name:string;kind:"wishes"|"shopping"|"checklist"},
   items:{id?:string;title:string;emoji:string}[],notify:boolean
  )=>{
   if(!notify)return {status:"skipped" as const,accepted:0,attempted:0,failed:0,delivered:false};
   const single=items.length===1;
   const title=single?`${items[0]!.emoji} ${items[0]!.title}`:
    `${selected.kind==="wishes"?"💛":selected.kind==="shopping"?"🛒":"☑️"} ${items.length} nowych pozycji`;
   const body=single?`${actor.display_name} dodał(a) do listy „${selected.name}”`:
    `${actor.display_name} dodał(a) do „${selected.name}”: ${items.slice(0,2).map(item=>item.title).join(", ")}${items.length>2?"…":""}`;
   const url=single&&items[0]?.id?`/?item=${items[0].id}`:`/?list=${selected.id}`;
   const icon=selected.kind==="wishes"?"gift":selected.kind==="shopping"?"cart":"check";
   return pushReport(await list(selected.id,actor.id,{title,body,icon,url,tag:`list-${selected.id}`}));
  }
 };
}
export type PushGateway=ReturnType<typeof createPushGateway>;
