import { changePassword, connectedApps, deleteAccount, disconnectApp, passwordChange, passwordConfirmation, passwordInput } from "./account.js";
import { getPublicProfile, updateProfile } from "./profiles.js";
import { people, requestFriend, acceptFriend, removeFriend, saveGroup, deleteGroup } from "./social.js";
import * as Effect from "effect/Effect";
import type { Effect as EffectType } from "effect/Effect";
import { z } from "zod";
import { AppError, assertSameOrigin, clearAttempts, consumeLimits, createSession, destroySession, minutes, passwordCheckOrDelay, passwordHash, publicIp, requireUser, userPayload } from "./security.js";
import { readImage } from "./attachments.js";
import { json, readJson } from "./http.js";
import { Store, now, uuid } from "./storage.js";
import { ZachciankaService, emojiInput, itemInput, itemPatch, restListInput, accessInput, inviteInput, groupInviteInput, usernameInput, noteInput, noteRestPatch, preferencesInput, wishSortInput } from "./services.js";
import { messagePayload, pushReport, pushReady, removeSubscription, saveSubscription, type PushGateway, type PushSubscriptionInput, type Env } from "./push.js";
import { NotificationsService, notificationInput, readNotification } from "./notifications.js";

const authInput=z.object({
 username:usernameInput,
 password:passwordInput,
 remember:z.boolean().default(true)
}).strict();
const signupInput=authInput.extend({displayName:z.string().trim().min(1).max(50)});
const friendInput=z.object({username:usernameInput}).strict();
const groupInput=z.object({
 name:z.string().trim().min(1).max(80),emoji:emojiInput,
 usernames:z.array(usernameInput).min(1).max(20).refine(names=>new Set(names).size===names.length,"Duplicate username.")
}).strict();
const listPatch=z.object({
 name:z.string().trim().min(1).max(80).optional(),
 emoji:emojiInput.optional(),
 accent:preferencesInput.shape.accent.nullable(),
 archived:z.boolean().optional()
}).strict();
const profileWindow=z.object({from:z.iso.datetime(),until:z.iso.datetime()}).strict().refine(({from,until})=>{
 const duration=Date.parse(until)-Date.parse(from);
 return duration>0&&duration<=32*86400000;
},"Choose a nonzero window no longer than 32 days.");
const subscription=z.object({
 endpoint:z.url(),
 expirationTime:z.number().nullable().optional(),
 keys:z.object({p256dh:z.string(),auth:z.string()})
}).strict();

export function parse<T extends z.ZodType>(schema:T,value:unknown):z.infer<T>{
 const validated=schema.safeParse(value);
 if(!validated.success)throw new AppError(400,validated.error.issues.map(issue=>issue.path.join(".")+": "+issue.message).join("; "),"validation_error");
 return validated.data;
}
async function perform<A>(run:EffectType<A,AppError>):Promise<A>{
 const result=await Effect.runPromise(Effect.match(run,{
  onFailure:(problem)=>({ok:false as const,problem}),
  onSuccess:(value)=>({ok:true as const,value})
 }));
 if(!result.ok)throw result.problem;
 return result.value;
}
function requireMethod(request:Request,method:string){
 if(request.method!==method)throw new AppError(405,"Method not allowed.","method_not_allowed");
}
export type WaitUntil=(task:Promise<unknown>)=>void;

export function createApi(db:Store,env:Env,push:PushGateway,waitUntil?:WaitUntil){
 const service=new ZachciankaService(db),notifications=new NotificationsService(db);
 const background=(task:Promise<unknown>)=>{
  const delivery=task.catch(()=>console.warn("Background notification failed"));
  if(waitUntil)waitUntil(delivery);
  else return delivery;
 };
 return async(request:Request,headers=new Headers()):Promise<Response|null>=>{
  const path=new URL(request.url).pathname,verb=request.method.toUpperCase();
  if(!path.startsWith("/api/"))return null;
  if(path==="/api/health"&&verb==="GET"){
   await db.get("SELECT id FROM users LIMIT 1");
   return json({ok:true,service:"zachcianka-cloudflare-worker",storage:"d1"},200,headers);
  }
  if(path==="/api/auth/register"&&verb==="POST"){
   assertSameOrigin(request);
   const data=parse(signupInput,await readJson(request));
   const ip=publicIp(request);
   await consumeLimits(db,[
    {key:"register:"+ip,max:10,windowMs:minutes(15)},
    {key:"register-day:"+ip,max:30,windowMs:minutes(24*60)}
   ]);
   if(await db.get("SELECT 1 FROM username_claims WHERE username=?",data.username))throw new AppError(409,"This username is already taken.","username_taken");
   const password=await passwordHash(data.password),id=uuid(),listId=uuid(),ts=now();
   try{
    await db.batch([
     {sql:"INSERT INTO users(id,username,display_name,password_hash,accent,created_at) VALUES(?,?,?,?,'#007aff',?)",
      values:[id,data.username,data.displayName,password,ts]},
     {sql:"INSERT INTO username_claims(username,user_id) VALUES(?,?)",values:[data.username,id]},
     {sql:"INSERT INTO lists(id,owner_id,name,kind,emoji,created_at,updated_at) VALUES(?,?,'Moje zachcianki','wishes','🔖',?,?)",
      values:[listId,id,ts,ts]},
     {sql:"INSERT INTO list_members(list_id,user_id,role,joined_at) VALUES(?,?,'owner',?)",
      values:[listId,id,ts]}
    ]);
   }catch(error){
    // Unique username collisions are the only expected constraint failure here.
    if(await db.get("SELECT 1 FROM username_claims WHERE username=?",data.username))throw new AppError(409,"This username is already taken.","username_taken");
    throw error;
   }
   await createSession(db,request,headers,id,data.remember);
   return json({user:userPayload((await db.user(id))!)},201,headers);
  }
  if(path==="/api/auth/login"&&verb==="POST"){
   assertSameOrigin(request);
   const data=parse(authInput,await readJson(request)),ip=publicIp(request),key=`login:${data.username}:${ip}`;
   await consumeLimits(db,[
    {key,max:10,windowMs:minutes(15)},
    {key:"login-ip:"+ip,max:40,windowMs:minutes(15)},
    {key:"login-user:"+data.username,max:50,windowMs:minutes(60)}
   ],"Too many attempts. Try again in 15 minutes.");
   const user=await db.byUsername(data.username);
   if(!(await passwordCheckOrDelay(data.password,user?.password_hash))||!user)
    throw new AppError(401,"Invalid username or password.","invalid_credentials");
   await clearAttempts(db,key);
   await createSession(db,request,headers,user.id,data.remember);
   return json({user:userPayload(user)},200,headers);
  }
  if(path==="/api/auth/logout"&&verb==="POST"){
   assertSameOrigin(request);
   if(request.body){
    const data=parse(z.object({pushEndpoint:z.url().optional()}).strict(),await readJson(request));
    if(data.pushEndpoint){
     const user=await requireUser(db,request,headers);
     await removeSubscription(db,user.id,data.pushEndpoint);
    }
   }
   await destroySession(db,request,headers);
   return json({ok:true},200,headers);
  }
  if(path==="/api/auth/me"&&verb==="GET"){
   const user=await requireUser(db,request,headers);
   return json({user:userPayload(user)},200,headers);
  }
  if(!["GET","HEAD","OPTIONS"].includes(verb))assertSameOrigin(request);
  const user=await requireUser(db,request,headers);
  if(path==="/api/account/sign-out-everywhere"&&verb==="POST"){
   await db.batch([
    {sql:"DELETE FROM sessions WHERE user_id=?",values:[user.id]},
    {sql:"UPDATE oauth_tokens SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",values:[now(),user.id]}
   ]);
   await destroySession(db,request,headers);
   return json({ok:true},200,headers);
  }
  if(path==="/api/account/delete"&&verb==="POST"){
   await deleteAccount(db,user,parse(passwordConfirmation,await readJson(request)).password);
   await destroySession(db,request,headers);
   return json({deleted:true},200,headers);
  }
  if(path==="/api/account/password"&&verb==="POST"){
   await changePassword(db,user,request,parse(passwordChange,await readJson(request)));
   return json({ok:true},200,headers);
  }
  if(path==="/api/account/apps"&&verb==="GET")return json({apps:await connectedApps(db,user)},200,headers);
  const app=path.match(/^\/api\/account\/apps\/([\w-]+)$/);
  if(app&&verb==="DELETE"){
   await disconnectApp(db,user,app[1]!);
   return json({ok:true},200,headers);
  }

  if(path==="/api/profile"&&verb==="PATCH"){
   return json({user:userPayload(await updateProfile(db,user,await readJson(request)))},200,headers);
  }
  const profile=path.match(/^\/api\/profiles\/([\w-]+)$/);
  if(profile&&verb==="GET")return json({profile:await getPublicProfile(db,user,profile[1]!)},200,headers);
  if(path==="/api/profile"&&verb==="GET"){
   const window=parse(profileWindow,Object.fromEntries(new URL(request.url).searchParams));
   return json(await perform(service.profile(user,new Date(window.from).toISOString(),new Date(window.until).toISOString())),200,headers);
  }
  if(path==="/api/home"&&verb==="GET"){
   const query=new URL(request.url).searchParams;
   const home=await perform(service.home(user,query.get("list"),query.get("item")));
   return json({user:userPayload(user),...home},200,headers);
  }
  if(path==="/api/dashboard"&&verb==="GET")return json(await perform(service.dashboard(user)),200,headers);
  if(path==="/api/notes"){
   if(verb==="GET")return json(await perform(service.notesFeed(user)),200,headers);
   if(verb==="POST"){
    const {partnerId,...input}=parse(noteInput.extend({partnerId:z.string().uuid()}),await readJson(request));
    return json({note:await perform(service.createPairedNote(user,partnerId,input))},201,headers);
   }
  }
  if(path==="/api/people"&&verb==="GET")return json(await people(db,user),200,headers);
  if(path==="/api/friends"&&verb==="POST"){
   const {username}=parse(friendInput,await readJson(request));
   const recipient=await requestFriend(db,user,username);
   background(push.users([recipient],{title:"Zachcianka",body:`${user.display_name} zaprasza Cię do znajomych`,url:"/?view=people",tag:"friend-"+user.id,icon:"message"}));
   return json({ok:true},201,headers);
  }
  const friend=path.match(/^\/api\/friends\/([\w-]+)(\/accept)?$/);
  if(friend){
   if(friend[2]&&verb==="POST")return json(await acceptFriend(db,user,friend[1]!),200,headers);
   if(!friend[2]&&verb==="DELETE")return json(await removeFriend(db,user,friend[1]!),200,headers);
  }
  if(path==="/api/groups"&&verb==="POST")return json(await saveGroup(db,user,parse(groupInput,await readJson(request))),201,headers);
  const groupId=path.match(/^\/api\/groups\/([\w-]+)$/)?.[1];
  if(groupId){
   if(verb==="PATCH")return json(await saveGroup(db,user,parse(groupInput,await readJson(request)),groupId),200,headers);
   if(verb==="DELETE")return json(await deleteGroup(db,user,groupId),200,headers);
  }
  if(path==="/api/notifications/recipients"&&verb==="GET"){
   return json({people:await perform(notifications.recipients(user))},200,headers);
  }
  if(path==="/api/notifications"&&verb==="GET"){
   const params=new URL(request.url).searchParams;
   const paging=parse(z.object({
    limit:z.coerce.number().int().min(1).max(50).default(20),
    cursor:z.string().uuid().optional()
   }).strict(),Object.fromEntries(params));
   return json(await perform(notifications.inbox(user,paging.limit,paging.cursor)),200,headers);
  }
  if(path==="/api/notifications"&&verb==="POST"){
   const input=parse(notificationInput,await readNotification(request));
   const saved=await perform(notifications.send(user,input));
   let pushStatus:{status:string;accepted:number;attempted:number;failed:number;delivered:boolean;detail?:string};
   if(!saved.created)pushStatus={status:"skipped_replay",accepted:0,attempted:0,failed:0,delivered:false};
   else {
    try{pushStatus=pushReport(await push.users([saved.notification.recipient_id],messagePayload(user,saved.notification)));}
    catch{pushStatus={status:"delivery_failed",accepted:0,attempted:0,failed:1,delivered:false};}
   }
   return json({notification:saved.notification,saved:true,created:saved.created,push:pushStatus},
    saved.created?201:200,headers);
  }
  const notificationImage=path.match(/^\/api\/notifications\/([\w-]+)\/(image|icon)$/);
  if(notificationImage&&verb==="GET"){
   const image=await perform(notifications.image(user,notificationImage[1]!,notificationImage[2]==="icon"?"icon":"image"));
   headers.set("Content-Type",image.contentType);
   headers.set("Cache-Control","private, no-store");
   headers.set("X-Content-Type-Options","nosniff");
   headers.set("Cross-Origin-Resource-Policy","same-origin");
   return new Response(image.bytes,{headers});
  }
  const notificationMatch=path.match(/^\/api\/notifications\/([\w-]+)(\/read)?$/);
  if(notificationMatch){
   const id=notificationMatch[1]!;
   if(verb==="GET"&&!notificationMatch[2]){
    return json({notification:await perform(notifications.detail(user,id))},200,headers);
   }
   if(verb==="POST"&&notificationMatch[2]){
    return json({notification:await perform(notifications.markRead(user,id))},200,headers);
   }
   throw new AppError(405,"Method not allowed.","method_not_allowed");
  }
  if(path==="/api/settings"&&verb==="PATCH"){
   const settings=parse(preferencesInput,await readJson(request));
   return json({user:userPayload(await perform(service.updatePreferences(user,settings)))},200,headers);
  }
  const sendInvites=(ids:string[])=>push.users(ids,{
   title:"Zaproszenie do listy",body:`${user.display_name} zaprasza Cię do wspólnej listy`,url:"/?view=lists",tag:"invite",icon:"bell"
  });
  if(path==="/api/lists"&&verb==="POST"){
   const input=parse(restListInput,await readJson(request));
   const list=await perform(service.createList(user,input));
   if(input.shareWith||input.shareGroup)background(
    db.all<{invitee_id:string}>("SELECT invitee_id FROM invitations WHERE list_id=? AND status='pending' AND inviter_id=?",list.id,user.id)
      .then(rows=>sendInvites(rows.map(row=>row.invitee_id))));
   return json({list},201,headers);
  }
  const listId=path.match(/^\/api\/lists\/([\w-]+)$/)?.[1];
  if(listId){
   if(verb==="GET")return json(await perform(service.detail(user,listId)),200,headers);
   if(verb==="PATCH"){
    const patch=parse(listPatch,await readJson(request));
    return json({list:await perform(service.updateList(user,listId,patch))},200,headers);
   }
   if(verb==="DELETE")return json(await perform(service.deleteList(user,listId)),200,headers);
  }
  const sortListId=path.match(/^\/api\/lists\/([\w-]+)\/sort$/)?.[1];
  if(sortListId&&verb==="PATCH"){
   const {filter,mode}=parse(wishSortInput,await readJson(request));
   return json({preference:await perform(service.setWishSort(user,sortListId,filter,mode))},200,headers);
  }
  const memberAccess=path.match(/^\/api\/lists\/([\w-]+)\/members\/([\w-]+)$/);
  if(memberAccess&&verb==="PATCH"){
   const {role}=parse(z.object({role:accessInput}).strict(),await readJson(request));
   return json(await perform(service.updateMemberAccess(user,memberAccess[1]!,memberAccess[2]!,role)),200,headers);
  }
  const actionMatch=path.match(/^\/api\/lists\/([\w-]+)\/(leave|transfer|invite|invite-group|members|items|notes)$/);
  if(actionMatch){
   const [,id,action]=actionMatch;
   if(!id)return null;
   requireMethod(request,"POST");
   if(action==="leave")return json(await perform(service.leaveList(user,id)),200,headers);
   if(action==="transfer"){
    const {userId}=parse(z.object({userId:z.string().uuid()}),await readJson(request));
    return json(await perform(service.transferList(user,id,userId)),200,headers);
   }
   if(action==="invite-group"){
    const input=parse(groupInviteInput,await readJson(request));
    const {recipients,...result}=await perform(service.inviteGroup(user,id,input));
    if(recipients.length)background(sendInvites(recipients));
    return json(result,201,headers);
   }
   if(action==="invite"){
    const invite=parse(inviteInput,await readJson(request));
    const result=await perform(service.invite(user,id,invite.username,invite.role));
    const recipient=await db.byUsername(invite.username);
    if(recipient)background(sendInvites([recipient.id]));
    return json(result,201,headers);
   }
   if(action==="members"){
    const {userId}=parse(z.object({userId:z.string().uuid()}),await readJson(request));
    return json(await perform(service.removeMember(user,id,userId)),200,headers);
   }
   if(action==="items"){
    const input=parse(itemInput,await readJson(request));
    const saved=await perform(service.createItem(user,id,input));
    if(saved.shouldNotify)background(push.addedItems(user,saved.list,[saved.item],true));
    return json({item:saved.item},201,headers);
   }
   if(action==="notes"){
    return json({note:await perform(service.createNote(user,id,parse(noteInput,await readJson(request))))},201,headers);
   }
  }
  const target=path.match(/^\/api\/(items|notes)\/([\w-]+)\/attachments$/);
  if(target&&verb==="POST"){
   const isNote=target[1]==="notes",parentId=target[2]!;
   await perform(service.checkUpload(user,isNote?"note":"item",parentId));
   const id=parse(z.string().uuid(),request.headers.get("X-Attachment-Id")??uuid());
   const image=await readImage(request);
   const attachment=isNote?await perform(service.createNoteAttachment(user,parentId,id,image))
    :await perform(service.createAttachment(user,parentId,id,image));
   return json({attachment},201,headers);
  }
  const media=path.match(/^\/api\/(note-)?attachments\/([\w-]+)$/);
  if(media){
   const attachmentId=media[2]!;
   if(verb==="GET"){
    const attachment=media[1]?await perform(service.readNoteAttachment(user,attachmentId))
     :await perform(service.readAttachment(user,attachmentId));
    headers.set("Content-Type",attachment.content_type);headers.set("Cache-Control","private, no-store");
    headers.set("X-Content-Type-Options","nosniff");headers.set("Content-Length",String(attachment.byte_size));
    headers.set("Content-Disposition","inline");headers.set("Cross-Origin-Resource-Policy","same-origin");
    return new Response(attachment.bytes,{headers});
   }
   if(verb==="DELETE")return json(await perform(media[1]?service.deleteNoteAttachment(user,attachmentId):service.deleteAttachment(user,attachmentId)),200,headers);
  }
  const pinItemId=path.match(/^\/api\/items\/([\w-]+)\/pin$/)?.[1];
  if(pinItemId&&verb==="PATCH"){
   const {pinned}=parse(z.object({pinned:z.boolean()}).strict(),await readJson(request));
   return json({item:await perform(service.setItemPin(user,pinItemId,pinned))},200,headers);
  }
  const itemId=path.match(/^\/api\/items\/([\w-]+)$/)?.[1];
  if(itemId){
   if(verb==="PATCH")return json({item:await perform(service.updateItem(user,itemId,parse(itemPatch,await readJson(request))))},200,headers);
   if(verb==="DELETE")return json(await perform(service.deleteItem(user,itemId)),200,headers);
  }
  const noteId=path.match(/^\/api\/notes\/([\w-]+)$/)?.[1];
  if(noteId){
   if(verb==="PATCH")return json({note:await perform(service.updateNote(user,noteId,parse(noteRestPatch,await readJson(request))))},200,headers);
   if(verb==="DELETE"){
    const expectedRevision=parse(z.coerce.number().int().min(1),new URL(request.url).searchParams.get("revision"));
    return json(await perform(service.deleteNote(user,noteId,expectedRevision)),200,headers);
   }
  }
  const cancelled=path.match(/^\/api\/invitations\/([\w-]+)$/);
  if(cancelled&&verb==="DELETE")return json(await perform(service.cancelInvite(user,cancelled[1]!)),200,headers);
  const invitation=path.match(/^\/api\/invitations\/([\w-]+)\/(accept|decline)$/);
  if(invitation&&verb==="POST")return json(await perform(service.respondInvite(user,invitation[1]!,invitation[2]==="accept")),200,headers);

  if(path==="/api/push/config"&&verb==="GET")return json({enabled:pushReady(env),publicKey:env.VAPID_PUBLIC_KEY??""},200,headers);
  if(path==="/api/push/subscribe"&&verb==="POST"){
   if(!pushReady(env))throw new AppError(503,"Push is not configured.","push_disabled");
   const data=parse(subscription,await readJson(request));
   try{await saveSubscription(db,user.id,data as PushSubscriptionInput);}
   catch{throw new AppError(400,"Invalid push subscription.","push_subscription_invalid");}
   return json({subscribed:true},201,headers);
  }
  if(path==="/api/push/unsubscribe"&&verb==="POST"){
   const {endpoint}=parse(z.object({endpoint:z.url()}),await readJson(request));
   await removeSubscription(db,user.id,endpoint);
   return json({subscribed:false},200,headers);
  }
  if(path==="/api/push/test"&&verb==="POST"){
   if(!pushReady(env))throw new AppError(503,"Push is not configured.","push_disabled");
   const delivered=await push.users([user.id],{title:"Zachcianka ✦",body:"Powiadomienia działają!",url:"/",tag:"push-test"});
   return json(delivered,200,headers);
  }
  return null;
 };
}
