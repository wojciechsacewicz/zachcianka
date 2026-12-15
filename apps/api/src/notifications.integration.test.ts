import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import type { Miniflare } from "miniflare";
import { createTestMiniflare } from "./test-support/miniflare.js";
import type { D1Database } from "@cloudflare/workers-types";
import { createApp } from "./app.js";
import type { Payload as PushPayload } from "./push.js";
import { Store } from "./storage.js";
import { nearCapJpeg, webp } from "./test-support/images.js";

const base="http://localhost:3000",password="Notifications2026!";
let miniflare:Miniflare,db:Store,app:ReturnType<typeof createApp>;
let ip=10;
const calls:{ids:string[];payload:PushPayload}[]=[];
type Payload=Record<string,any>;
const pushFake=async(ids:string[],payload:PushPayload)=>{
 calls.push({ids,payload});
 return {sent:ids.length,attempted:ids.length,failed:0,disabled:false};
};
class Actor {
 cookie="";
 constructor(readonly username:string){}
 async request(path:string,method="GET",body?:unknown,endpoint=app){
  const response=await endpoint(new Request(base+path,{method,headers:{
   Origin:base,...(this.cookie?{Cookie:this.cookie}:{}),...(body===undefined?{}:{"Content-Type":"application/json"}),
   "cf-connecting-ip":"198.18.3."+ip
  },...(body===undefined?{}:{body:JSON.stringify(body)})}));
  const cookie=response.headers.get("set-cookie");
  if(cookie)this.cookie=cookie.split(";")[0]!;
  let data:Payload={};try{data=await response.json() as Payload;}catch{}
  return {status:response.status,data};
 }
 register(){ip++;return this.request("/api/auth/register","POST",{username:this.username,password,displayName:this.username,remember:true});}
 post(path:string,value:unknown,endpoint=app){return this.request(path,"POST",value,endpoint);}
 get(path:string,endpoint=app){return this.request(path,"GET",undefined,endpoint);}
}
before(async()=>{
 miniflare=createTestMiniflare("notifications-tests", ["nodejs_compat"]);
 const d1=await miniflare.getD1Database("DB");
 const folder=join(dirname(fileURLToPath(import.meta.url)),"../migrations");
 const migrations=readdirSync(folder).filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort();
 assert.equal(new Set(migrations.map(name=>name.slice(0,4))).size,migrations.length,
  "Migration versions must be unique; never reuse deployed numbers.");
 for(const filename of migrations){
  const source=readFileSync(join(folder,filename),"utf8");
  for(const sql of source.split(";").map(value=>value.trim()).filter(Boolean))await d1.prepare(sql).run();
 }
 db=new Store(d1 as unknown as D1Database);
 app=createApp({DB:d1 as unknown as D1Database},undefined,pushFake);
});
after(async()=>{await miniflare?.dispose();});

async function share(owner:Actor,recipient:Actor,listId:string,role="editor"){
 assert.equal((await owner.post(`/api/lists/${listId}/invite`,{username:recipient.username,role})).status,201);
 const invite=(await recipient.get("/api/dashboard")).data.invitations.find((v:{list_id:string})=>v.list_id===listId);
 assert.ok(invite);
 assert.equal((await recipient.post(`/api/invitations/${invite.id}/accept`,{})).status,200);
}
async function oauthToken(actor:Actor,scope:string){
 const user=(await db.byUsername(actor.username))!,clientId=crypto.randomUUID(),secret=crypto.randomUUID(),refresh=crypto.randomUUID();
 const expires=new Date(Date.now()+3600_000).toISOString(),later=new Date(Date.now()+86400_000).toISOString(),stamp=new Date().toISOString();
 await db.run("INSERT INTO oauth_clients(id,client_name,redirect_uris,created_at) VALUES(?,?,?,?)",
  clientId,"Integration test",JSON.stringify(["http://localhost:3030/callback"]),stamp);
 await db.run(`INSERT INTO oauth_tokens(access_hash,refresh_hash,client_id,user_id,scope,resource,expires_at,refresh_expires_at,created_at,family_id)
  VALUES(?,?,?,?,?,?,?,?,?,?)`,createHash("sha256").update(secret).digest("hex"),createHash("sha256").update(refresh).digest("hex"),
  clientId,user.id,scope,base+"/mcp",expires,later,stamp,crypto.randomUUID());
 return secret;
}
async function mcp(bearer:string,method:string,params:Payload){
 const response=await app(new Request(base+"/mcp",{method:"POST",headers:{
  "content-type":"application/json","accept":"application/json, text/event-stream","mcp-protocol-version":"2025-11-25","authorization":"Bearer "+bearer
 },body:JSON.stringify({jsonrpc:"2.0",id:crypto.randomUUID(),method,params})}));
 const raw=await response.text();
 const text=response.headers.get("content-type")?.includes("text/event-stream")?
  raw.split("\n").find(line=>line.startsWith("data: "))?.slice(6)??"{}":raw;
 return {status:response.status,payload:JSON.parse(text) as Payload};
}
async function tool(bearer:string,name:string,args:Payload){
 const result=await mcp(bearer,"tools/call",{name,arguments:args});
 let data:Payload={};
 try{data=result.payload.result?.content?.[0]?.text?JSON.parse(result.payload.result.content[0].text) as Payload:{};}
 catch{/* MCP error content is allowed to be plain text. */}
 return {status:result.status,result:result.payload.result as Payload,data};
}

test("MCP tools/call: default notify, 10/30 atomic items, retry, muted batch, deny and strict emoji",async()=>{
 const alice=new Actor("mcpnotificationsa"),bob=new Actor("mcpnotificationsb"),outsider=new Actor("mcpnotificationsc");
 assert.equal((await alice.register()).status,201);
 assert.equal((await bob.register()).status,201);
 assert.equal((await outsider.register()).status,201);
 const list=(await alice.get("/api/dashboard")).data.lists[0];
 await share(alice,bob,list.id);
 const token=await oauthToken(bob,"lists:read lists:write notifications:read notifications:send");
 const readOnly=await oauthToken(bob,"lists:read");
 const initialized=await mcp(token,"initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"test",version:"1"}});
 assert.equal(initialized.status,200);
 assert.match(initialized.payload.result.instructions??"",/emoji/);
 const tools=await mcp(token,"tools/list",{});
 const addSchema=tools.payload.result.tools.find((entry:{name:string})=>entry.name==="add_items");
 assert.ok(addSchema.description.includes("TRUE"));
 assert.ok(addSchema.inputSchema.properties.notify);
 assert.ok(tools.payload.result.tools.some((entry:{name:string})=>entry.name==="send_notification"));
 const listCall=await tool(token,"list_lists",{});
 assert.ok(listCall.data.some((entry:{id:string})=>entry.id===list.id));
 const ten=[
  ["Kinder Bueno","🍫"],["Słuchawki","🎧"],["Dresy","👖"],["RX 7800 XT","🎮"],
  ["Mleko","🥛"],["Spaghetti","🍝"],["Kawa","☕"],["Kwiaty","💐"],["Notes","📓"],["Rower","🚲"]
 ].map(([title,emoji])=>({title,emoji}));
 const before=calls.length;
 const added=await tool(token,"add_items",{list_id:list.id,items:ten,operation_id:"batch-ten-2026"});
 assert.equal(added.data.ok,true);assert.equal(added.data.added,10);assert.equal(added.data.count,10);
 assert.equal(new Set(added.data.items.map((entry:{id:string})=>entry.id)).size,10);
 assert.equal(added.data.push.status,"accepted_by_push_service");
 assert.equal(calls.length-before,1);
 assert.deepEqual(calls.at(-1)?.ids,[(await db.byUsername(alice.username))!.id]);
 assert.match(calls.at(-1)!.payload.title,/10/);
 assert.equal((await alice.get(`/api/lists/${list.id}`)).data.items.length,10);
 const replay=await tool(token,"add_items",{list_id:list.id,items:ten,operation_id:"batch-ten-2026"});
 assert.equal(replay.data.status,"replayed");assert.equal(replay.data.added,0);assert.equal(calls.length-before,1);
 assert.deepEqual(replay.data.items.map((v:{id:string})=>v.id),added.data.items.map((v:{id:string})=>v.id));
 const collision=await tool(token,"add_items",{list_id:list.id,items:[{title:"Not the same",emoji:"🔔"}],operation_id:"batch-ten-2026"});
 assert.equal(collision.result.isError,true);
 const muted=await tool(token,"add_items",{list_id:list.id,items:[{title:"Cisza",emoji:"🤫"}],notify:false,operation_id:"batch-mute-2026"});
 assert.equal(muted.data.added,1);assert.equal(muted.data.push.status,"skipped");assert.equal(calls.length-before,1);
 const single=await tool(token,"add_items",{list_id:list.id,items:[{title:"Chleb",emoji:"🍞"}],operation_id:"batch-single-2026"});
 assert.equal(single.data.added,1);assert.match(calls.at(-1)!.payload.title,/🍞 Chleb/);
 const thirty=await tool(token,"add_items",{list_id:list.id,
  items:Array.from({length:30},(_,index)=>({title:`Zakup ${index}`,emoji:"🛒"})),notify:false,operation_id:"batch-thirty-2026"});
 assert.equal(thirty.data.count,30);
 const invalid=await tool(token,"add_items",{list_id:list.id,items:[{title:"valid",emoji:"🍞"},{title:"bad",emoji:"🤖🤖"}],operation_id:"batch-invalid-2026"});
 assert.ok(invalid.result?.isError||invalid.status!==200);
 const over=await tool(token,"add_items",{list_id:list.id,items:Array.from({length:31},(_,i)=>({title:String(i),emoji:"🛒"}))});
 assert.ok(over.result?.isError||over.status!==200);
 assert.equal((await alice.get(`/api/lists/${list.id}`)).data.items.length,42);
 const denied=await tool(readOnly,"add_items",{list_id:list.id,items:[{title:"read only",emoji:"🔒"}]});
 assert.equal(denied.result.isError,true);
 const privateList=(await outsider.get("/api/dashboard")).data.lists[0];
 assert.equal((await tool(token,"get_list",{list_id:privateList.id})).result.isError,true);
 assert.equal((await tool(token,"add_items",{list_id:privateList.id,items:[{title:"no",emoji:"🔒"}]})).result.isError,true);
});

test("Private D1 Inbox + REST/MCP: permission scopes, safe URL, no push, read, paging, retries, rate limits",async()=>{
 const alice=new Actor("notificationalice"),bob=new Actor("notificationbob"),eve=new Actor("notificationeve");
 await alice.register();await bob.register();await eve.register();
 const list=(await alice.get("/api/dashboard")).data.lists[0];
 await share(alice,bob,list.id,"viewer");
 const noPushApp=createApp({DB:db.db});
 const key="case-unique-m1";
 const input={recipientUsername:bob.username,title:"Hej!",message:"Sprawdź nasze plany",redirectUrl:"https://example.com/hello?q=1",idempotencyKey:key};
 const send=await alice.post("/api/notifications",input,noPushApp);
 assert.equal(send.status,201);assert.equal(send.data.created,true);assert.equal(send.data.saved,true);
 assert.equal(send.data.push.status,"not_configured");
 const id=send.data.notification.id;
 assert.equal((await bob.get("/api/notifications",noPushApp)).data.unread,1);
 assert.equal((await eve.get(`/api/notifications/${id}`)).status,404);
 assert.equal((await alice.get(`/api/notifications/${id}`)).status,404);
 assert.equal((await eve.post(`/api/notifications/${id}/read`,{})).status,404);
 assert.equal((await alice.post("/api/notifications",input)).data.created,false);
 const conflicting=await alice.post("/api/notifications",{...input,title:"Different"});
 assert.equal(conflicting.status,409);
 assert.equal((await alice.post("/api/notifications",{recipientUsername:eve.username,title:"Illegal",message:"No access"})).status,403);
 assert.equal((await alice.post("/api/notifications",{recipientUsername:alice.username,title:"Self",message:"No"})).status,403);
 for(const redirectUrl of ["javascript:alert(1)","data:text/html,test","http://evil.test","//evil.test","/\\evil.test","https://user:pass@example.test"]){
  assert.equal((await alice.post("/api/notifications",{...input,idempotencyKey:crypto.randomUUID(),redirectUrl})).status,400,redirectUrl);
 }
 const internal=await alice.post("/api/notifications",{recipientUsername:bob.username,title:"W domu",message:"Wróć do Zachcianki",
  redirectUrl:"/?list="+list.id,idempotencyKey:"case-unique-internal"});
 assert.equal(internal.status,201);
 assert.match(internal.data.notification.redirect_url,/^\//);
 const inbox=await bob.get("/api/notifications?limit=1");
 assert.equal(inbox.status,200);assert.equal(inbox.data.notifications.length,1);
 assert.ok(inbox.data.nextCursor);assert.equal(inbox.data.unread,2);
 const next=await bob.get("/api/notifications?limit=1&cursor="+inbox.data.nextCursor);
 assert.equal(next.data.notifications.length,1);assert.equal(next.data.nextCursor,null);
 assert.notEqual(next.data.notifications[0].id,inbox.data.notifications[0].id);
 assert.equal((await bob.get("/api/notifications?cursor="+crypto.randomUUID())).status,400);
 const detail=await bob.get(`/api/notifications/${id}`);
 assert.equal(detail.data.notification.redirect_url,"https://example.com/hello?q=1");
 const marked=await bob.post(`/api/notifications/${id}/read`,{});
 assert.ok(marked.data.notification.read_at);
 assert.equal((await bob.post(`/api/notifications/${id}/read`,{})).status,200);
 assert.equal((await bob.get("/api/notifications")).data.unread,1);
 const authorized=await oauthToken(alice,"notifications:read notifications:send");
 const noScope=await oauthToken(alice,"lists:read lists:write");
 const listing=await tool(authorized,"list_notification_recipients",{});
 assert.ok(listing.data.some((p:{username:string})=>p.username===bob.username));
 assert.ok(!listing.data.some((p:{username:string})=>p.username===eve.username));
 assert.equal((await tool(noScope,"send_notification",{recipient_username:bob.username,title:"No",message:"Access"})).result.isError,true);
 const firstCall=await tool(authorized,"send_notification",{recipient_username:bob.username,title:"MCP hello",message:"Read me",
  redirect_url:"/","idempotency_key":"mcp-one-test"});
 assert.equal(firstCall.data.saved,true);assert.equal(firstCall.data.created,true);
 const repeat=await tool(authorized,"send_notification",{recipient_username:bob.username,title:"MCP hello",message:"Read me",
  redirect_url:"/","idempotency_key":"mcp-one-test"});
 assert.equal(repeat.data.created,false);assert.equal(repeat.data.push.status,"skipped_replay");
 assert.equal((await tool(authorized,"list_notifications",{})).data.notifications.length,0);
 const reader=await oauthToken(bob,"notifications:read");
 assert.ok((await tool(reader,"list_notifications",{})).data.notifications.some((n:{id:string})=>n.id===firstCall.data.id));
 assert.equal((await tool(reader,"mark_notification_read",{notification_id:firstCall.data.id})).data.id,firstCall.data.id);
 assert.equal((await tool(authorized,"mark_notification_read",{notification_id:firstCall.data.id})).result.isError,true);
 for(let i=0;i<27;i++){
  const sent=await alice.post("/api/notifications",{recipientUsername:bob.username,title:"Rate "+i,message:"Rate",idempotencyKey:"rate-case-"+i});
  assert.equal(sent.status,201,"notification "+i);
 }
 const limited=await alice.post("/api/notifications",{recipientUsername:bob.username,title:"Too many",message:"Stop",idempotencyKey:"rate-case-30"});
 assert.equal(limited.status,429);
 assert.equal((await bob.get("/api/notifications")).data.unread,28);
});


test("Parallel MCP and REST retries create one batch/message and issue one push each",async()=>{
 const alice=new Actor("racealice"),bob=new Actor("racebob");
 await alice.register();await bob.register();
 const list=(await alice.get("/api/dashboard")).data.lists[0];
 await share(alice,bob,list.id,"editor");
 const bearer=await oauthToken(bob,"lists:read lists:write notifications:send");
 const batch={list_id:list.id,items:[{title:"One shared wish",emoji:"🧭"}],operation_id:"parallel-mcp-batch"};
 const before=calls.length;
 const writes=await Promise.all(Array.from({length:8},()=>tool(bearer,"add_items",batch)));
 assert.equal(writes.filter(response=>response.data.status==="created").length,1);
 assert.equal(writes.filter(response=>response.data.status==="replayed").length,7);
 assert.equal(writes.filter(response=>response.result.isError).length,0);
 assert.equal(calls.length-before,1);
 const saved=(await alice.get(`/api/lists/${list.id}`)).data.items.filter((row:{title:string})=>row.title==="One shared wish");
 assert.equal(saved.length,1);
 assert.ok(writes.every(response=>response.data.items[0].id===saved[0].id));
 const message={recipientUsername:bob.username,title:"Concurrent note",message:"Only once",
  idempotencyKey:"parallel-direct-message"};
 const pushed=calls.length;
 const sends=await Promise.all(Array.from({length:8},()=>alice.post("/api/notifications",message)));
 assert.equal(sends.filter(value=>value.data.created).length,1);
 assert.equal(sends.filter(value=>!value.data.created).length,7);
 assert.equal(calls.length-pushed,1);
 const received=(await bob.get("/api/notifications?limit=50")).data.notifications.filter(
  (row:{title:string})=>row.title==="Concurrent note");
 assert.equal(received.length,1);
 const unavailablePush=createApp({DB:db.db},undefined,async()=>{throw Error("Simulated provider outage");});
 const savedWithoutPush=await alice.post("/api/notifications",{
  recipientUsername:bob.username,title:"Offline Inbox",message:"Still persisted",
  redirectUrl:"/?list="+list.id,idempotencyKey:"simulated-provider-outage"
 },unavailablePush);
 assert.equal(savedWithoutPush.status,201);
 assert.equal(savedWithoutPush.data.saved,true);
 assert.equal(savedWithoutPush.data.push.status,"delivery_failed");
 assert.equal((await bob.get("/api/notifications?limit=50")).data.notifications.some(
  (row:{title:string})=>row.title==="Offline Inbox"),true);
 const bobId=(await db.byUsername(bob.username))!.id;
 assert.equal((await alice.post(`/api/lists/${list.id}/members`,{userId:bobId})).status,200);
 assert.equal((await bob.post("/api/notifications",{
  recipientUsername:alice.username,title:"No access",message:"Unlinked people"
 })).status,403);
 assert.equal((await bob.get("/api/notifications?limit=50")).data.notifications.some(
  (row:{title:string})=>row.title==="Offline Inbox"),true);
});

test("MCP shared note uses the same paired_notes store as UI, with access and revision control",async()=>{
 const owner=new Actor("pairedmcpowner"),partner=new Actor("pairedmcppartner"),outsider=new Actor("pairedmcpoutsider");
 assert.equal((await owner.register()).status,201);
 assert.equal((await partner.register()).status,201);
 assert.equal((await outsider.register()).status,201);
 const list=(await owner.get("/api/dashboard")).data.lists[0];
 await share(owner,partner,list.id,"viewer");
 const outsiderId=(await db.byUsername(outsider.username))!.id;
 const partnerId=(await db.byUsername(partner.username))!.id;
 const ownerToken=await oauthToken(owner,"lists:read lists:write");
 const partnerToken=await oauthToken(partner,"lists:read lists:write");
 const outsiderToken=await oauthToken(outsider,"lists:read lists:write");
 const listNotes=await tool(ownerToken,"list_notes",{});
 assert.equal(listNotes.result.isError,undefined);
 assert.ok(listNotes.data.people.some((person:{id:string;username:string})=>person.id===partnerId&&person.username===partner.username));
 assert.ok(!listNotes.data.people.some((person:{id:string})=>person.id===outsiderId));
 const available=await mcp(ownerToken,"tools/list",{});
 const names=available.payload.result.tools.map((entry:{name:string})=>entry.name);
 assert.ok(names.includes("create_shared_note"));
 assert.match(available.payload.result.tools.find((entry:{name:string})=>entry.name==="add_sticky_note")!.description,/LIST-SCOPED/);
 const noteInput={title:"Przepis na ciabattę",body:"## Składniki\n- Ciabatta\n- Mozzarella",color:"pink"};
 const created=await tool(ownerToken,"create_shared_note",{partner_id:partnerId,note:noteInput});
 assert.equal(created.result.isError,undefined);
 assert.equal(created.data.scope,"shared");
 assert.equal(created.data.partner_id,partnerId);
 assert.equal(created.data.list_id,null);
 assert.equal(created.data.revision,1);
 const id=created.data.id;
 assert.equal((await db.get<{count:number}>("SELECT count(*) AS count FROM paired_notes WHERE id=?",id))?.count,1);
 assert.equal((await db.get<{count:number}>("SELECT count(*) AS count FROM notes WHERE id=?",id))?.count,0);
 const viewed=await partner.get("/api/notes");
 assert.equal(viewed.status,200);
 assert.equal(viewed.data.notes.find((entry:{id:string})=>entry.id===id)?.body,noteInput.body);
 assert.equal((await partner.get(`/api/lists/${list.id}`)).data.notes.some((entry:{id:string})=>entry.id===id),false);
 const denied=await tool(outsiderToken,"create_shared_note",{partner_id:partnerId,note:noteInput});
 assert.equal(denied.result.isError,true);
 assert.equal((await tool(outsiderToken,"edit_sticky_note",{
  note_id:id,changes:{body:"Not allowed",expectedRevision:1}
 })).result.isError,true);
 const editing=await tool(partnerToken,"edit_sticky_note",{
  note_id:id,changes:{body:"## Składniki\n- Ciabatta\n- Mozzarella\n- Pomidorki",expectedRevision:1}
 });
 assert.equal(editing.result.isError,undefined);
 assert.equal(editing.data.revision,2);
 const stale=await tool(ownerToken,"edit_sticky_note",{
  note_id:id,changes:{body:"Overwrite",expectedRevision:1}
 });
 assert.equal(stale.result.isError,true);
 assert.equal((await owner.get("/api/notes")).data.notes.find((entry:{id:string})=>entry.id===id)?.revision,2);
 // Both UI and MCP can edit the very same revisioned record.
 const webEdit=await owner.request(`/api/notes/${id}`,"PATCH",{title:"Nowa nazwa",expectedRevision:2});
 assert.equal(webEdit.status,200);
 assert.equal(webEdit.data.note.revision,3);
 assert.equal((await tool(partnerToken,"list_notes",{})).data.notes.find((entry:{id:string})=>entry.id===id)?.title,"Nowa nazwa");
 // Sharing revocation removes access to the existing paired note, without exposing it to outsiders.
 assert.equal((await owner.post(`/api/lists/${list.id}/members`,{userId:partnerId})).status,200);
 assert.equal((await tool(partnerToken,"list_notes",{})).data.notes.some((entry:{id:string})=>entry.id===id),false);
 assert.equal((await tool(partnerToken,"edit_sticky_note",{
  note_id:id,changes:{body:"No longer shared",expectedRevision:3}
 })).result.isError,true);
 assert.equal((await tool(ownerToken,"list_notes",{})).data.notes.some((entry:{id:string})=>entry.id===id),false);
});

test("MCP default wish push addresses every other member exactly once, not the author",async()=>{
 const owner=new Actor("pushownerx"),editor=new Actor("pusheditorx"),viewer=new Actor("pushviewerx"),stranger=new Actor("pushstrangerx");
 await Promise.all([owner.register(),editor.register(),viewer.register(),stranger.register()]);
 const list=(await owner.get("/api/dashboard")).data.lists[0];
 await share(owner,editor,list.id,"editor");
 await share(owner,viewer,list.id,"viewer");
 const ownerId=(await db.byUsername(owner.username))!.id;
 const viewerId=(await db.byUsername(viewer.username))!.id;
 const editorId=(await db.byUsername(editor.username))!.id;
 const strangerId=(await db.byUsername(stranger.username))!.id;
 const bearer=await oauthToken(editor,"lists:read lists:write notifications:send");
 const initial=calls.length;
 const ten=Array.from({length:10},(_,i)=>({title:`Życzenie ${i+1}`,emoji:"🎁"}));
 const added=await tool(bearer,"add_items",{list_id:list.id,items:ten,operation_id:"test-owner-viewer-push"});
 assert.equal(added.data.count,10);
 assert.equal(added.data.push.status,"accepted_by_push_service");
 assert.equal(added.data.push.delivered,false);
 assert.equal(calls.length,initial+1);
 assert.deepEqual([...calls.at(-1)!.ids].sort(),[ownerId,viewerId].sort());
 assert.ok(!calls.at(-1)!.ids.includes(editorId));
 assert.ok(!calls.at(-1)!.ids.includes(strangerId));
 assert.match(calls.at(-1)!.payload.title,/10/);
 const muted=await tool(bearer,"add_items",{list_id:list.id,notify:false,items:[{title:"Cichy zakup",emoji:"🛒"}],
  operation_id:"test-owner-viewer-muted"});
 assert.equal(muted.data.count,1);
 assert.equal(muted.data.push.status,"skipped");
 assert.equal(calls.length,initial+1);
 const direct=await tool(bearer,"send_notification",{recipient_username:owner.username,
  title:"Hej",message:"To tylko do właściciela",idempotency_key:"test-owner-direct-message"});
 assert.equal(direct.data.created,true);
 assert.equal(calls.length,initial+2);
 assert.deepEqual(calls.at(-1)!.ids,[ownerId]);
 assert.ok(!calls.at(-1)!.ids.includes(editorId));
 // REST uses the same gateway, but respects the explicit wish editor's notify preference.
 const restStart=calls.length;
 const scheduled:Promise<unknown>[]=[];
 const restApp=createApp({DB:db.db},task=>{scheduled.push(task);},pushFake);
 const restOptIn=await owner.post(`/api/lists/${list.id}/items`,{title:"REST powiadomienie",emoji:"📨",notify:true},restApp);
 assert.equal(restOptIn.status,201);
 assert.equal(scheduled.length,1,"Cloudflare waitUntil must schedule the push only after persistence");
 await Promise.all(scheduled.splice(0));
 assert.equal(calls.length,restStart+1);
 assert.deepEqual([...calls.at(-1)!.ids].sort(),[editorId,viewerId].sort());
 assert.ok(!calls.at(-1)!.ids.includes(ownerId));
 const restSilent=await owner.post(`/api/lists/${list.id}/items`,{title:"REST ciche",emoji:"🤫",notify:false},restApp);
 assert.equal(restSilent.status,201);
 assert.equal(scheduled.length,0,"Muted REST creation must not schedule a push");
 assert.equal(calls.length,restStart+1);
});


test("Agent-native MCP: one-call resolution, duplicate skipping, retries, pagination and atomic bulk lifecycle",async()=>{
 const alice=new Actor("agentmcpalice"),bob=new Actor("agentmcpbob"),eve=new Actor("agentmcpeve");
 for(const actor of [alice,bob,eve])assert.equal((await actor.register()).status,201);
 const token=await oauthToken(alice,"lists:read lists:write");
 const bobToken=await oauthToken(bob,"lists:read lists:write");
 const readonly=await oauthToken(alice,"lists:read");
 const source=(await tool(token,"create_list",{name:"Groceries",kind:"shopping",emoji:"🛒"})).data;
 assert.ok(source.id);
 const first=await tool(token,"add_items",{list_kind:"shopping",notify:false,operation_id:"agent-groceries-01",
  items:[{title:"Milk",emoji:"🥛"},{title:"Milk",emoji:"🥛"},{title:"Bread",emoji:"🍞"}]});
 assert.equal(first.data.added,2);assert.equal(first.data.skipped,1);assert.equal(first.data.list_id,source.id);
 const replay=await tool(token,"add_items",{list_name:"groceries",notify:false,operation_id:"agent-groceries-01",
  items:[{title:"Milk",emoji:"🥛"},{title:"Milk",emoji:"🥛"},{title:"Bread",emoji:"🍞"}]});
 assert.equal(replay.data.status,"replayed");assert.deepEqual(replay.data.items,first.data.items);
 const concurrent=await Promise.all(["agent-duplicate-01","agent-duplicate-02"].map(operation_id=>tool(token,"add_items",{
  list_name:"Groceries",notify:false,operation_id,items:[{title:"Coffee",emoji:"☕"}]
 })));
 assert.equal(concurrent.reduce((sum,result)=>sum+Number(result.data.added),0),1);
 const other=(await tool(token,"create_list",{name:"Other groceries",kind:"shopping"})).data;
 assert.ok(other.id);
 const ambiguous=await tool(token,"add_items",{list_kind:"shopping",items:[{title:"Nope",emoji:"🚫"}],notify:false});
 assert.equal(ambiguous.result.isError,true);
 assert.match(ambiguous.result.content[0].text,/Ambiguous list/);
 const page=await tool(token,"search_items",{list_id:source.id,limit:1});
 assert.equal(page.data.items.length,1);assert.ok(page.data.nextCursor);assert.equal(page.data.items[0].note,undefined);
 const second=await tool(token,"search_items",{list_id:source.id,limit:1,cursor:page.data.nextCursor});
 assert.notEqual(page.data.items[0].id,second.data.items[0].id);
 const ids=first.data.items.map((item:{id:string})=>item.id);
 const milk=(await tool(token,"search_items",{query:"milk",list_kind:"shopping"})).data.items;
 assert.equal(milk.length,1);
 assert.equal((await tool(token,"get_item",{item_id:milk[0].id})).data.title,"Milk");
 assert.equal((await tool(readonly,"update_items",{item_ids:ids,changes:{completed:true}})).result.isError,true);
 assert.equal((await tool(token,"update_items",{item_ids:ids,changes:{completed:true}})).data.count,2);
 assert.equal((await tool(token,"search_items",{list_id:source.id,status:"completed"})).data.items.length,2);
 assert.equal((await tool(token,"search_items",{list_id:source.id})).data.items.length,1);
 assert.equal((await tool(token,"update_items",{item_ids:ids,changes:{completed:false}})).data.count,2);
 assert.equal((await tool(token,"move_items",{item_ids:ids,list_name:"Other groceries"})).data.count,2);
 assert.equal((await tool(token,"search_items",{list_id:other.id})).data.items.length,2);
 const eveList=(await eve.get("/api/dashboard")).data.lists[0];
 const eveItem=(await eve.post(`/api/lists/${eveList.id}/items`,{title:"Private",emoji:"🔒"})).data.item;
 assert.ok(eveItem.id);
 const forbidden=await tool(token,"delete_items",{item_ids:[ids[0],eveItem.id]});
 assert.equal(forbidden.result.isError,true);
 assert.equal((await tool(token,"get_item",{item_id:ids[0]})).data.id,ids[0]);
 assert.equal((await tool(token,"get_item",{item_id:eveItem.id})).result.isError,true);
 assert.equal((await tool(token,"invite_to_list",{list_id:other.id,username:bob.username,role:"viewer"})).data.invited,bob.username);
 const invitation=(await tool(bobToken,"list_invitations",{})).data.find((entry:{list_id:string})=>entry.list_id===other.id);
 assert.ok(invitation.id);
 assert.equal((await tool(bobToken,"respond_to_invitation",{invitation_id:invitation.id,accept:true})).data.accepted,true);
 assert.equal((await tool(bobToken,"delete_items",{item_ids:ids})).result.isError,true);
 const member=(await tool(token,"list_members",{list_id:other.id})).data.members.find((entry:{username:string})=>entry.username===bob.username);
 assert.equal(member.role,"viewer");
 assert.equal((await tool(token,"manage_list_access",{list_id:other.id,action:{type:"change_role",user_id:member.user_id,role:"editor"}})).data.updated,true);
 assert.equal((await tool(bobToken,"update_items",{item_ids:ids,changes:{completed:true}})).data.count,2);
 assert.equal((await tool(token,"delete_items",{item_ids:ids})).data.count,2);
 assert.equal((await tool(token,"search_items",{list_id:other.id,status:"all"})).data.items.length,0);
 assert.equal((await tool(token,"delete_list",{list_id:other.id})).result.isError,true);
 assert.equal((await tool(token,"update_list",{list_id:other.id,changes:{name:"Archived test",archived:true}})).data.archived,true);
 assert.equal((await tool(token,"add_items",{list_id:other.id,items:[{title:"No",emoji:"🚫"}]})).result.isError,true);
 assert.equal((await tool(token,"update_list",{list_id:other.id,changes:{archived:false}})).data.archived,false);
 const note=(await tool(token,"add_sticky_note",{list_id:other.id,note:{title:"Note",body:"Long body",color:"yellow"}})).data;
 assert.ok(note.id);
 const notes=(await tool(token,"list_notes",{compact:true,limit:10})).data.notes;
 const summary=notes.find((entry:{id:string})=>entry.id===note.id);
 assert.equal(summary.title,"Note");assert.equal(summary.body,undefined);
 const full=(await tool(token,"get_note",{note_id:note.id})).data;
 assert.equal(full.body,"Long body");
 assert.equal((await tool(token,"delete_note",{note_id:note.id,expected_revision:full.revision+1})).result.isError,true);
 assert.equal((await tool(token,"delete_note",{note_id:note.id,expected_revision:full.revision})).data.deleted,true);
 assert.equal((await tool(token,"get_note",{note_id:note.id})).result.isError,true);
 await tool(token,"update_list",{list_id:other.id,changes:{archived:true}});
 assert.equal((await tool(token,"delete_list",{list_id:other.id})).data.deleted,true);
});

test("private screenshots are atomic, quota-accounted, replayable and recipient-only across REST and MCP",async()=>{
 const sender=new Actor("image_sender"),recipient=new Actor("image_recipient");
 await sender.register();await recipient.register();
 await share(sender,recipient,(await sender.get("/api/dashboard")).data.lists[0].id,"viewer");
 const path="/api/notifications",jpeg=nearCapJpeg();
 const image={mime_type:"image/jpeg",data:Buffer.from(jpeg).toString("base64")};
 const other={mime_type:"image/webp",data:Buffer.from(webp).toString("base64")};
 const input={recipientUsername:recipient.username,title:"Plans",message:"**Hello**",image,idempotencyKey:crypto.randomUUID()};
 for(const invalid of [{...image,data:"abcd"},{...image,data:"!?"},{...other,mime_type:"image/jpeg"},[image]]){
  assert.equal((await sender.post(path,{...input,image:invalid})).status,400);
 }
 assert.equal((await sender.post(path,{...input,message:"x".repeat(2001)})).status,400);
 assert.equal((await sender.post(path,{...input,message:"x".repeat(65536)})).status,413);
 assert.equal((await sender.post("/api/lists",input)).status,413);
 assert.equal((await recipient.get(path)).data.unread,0);
 const start=calls.length;
 const results=await Promise.all([sender.post(path,input),sender.post(path,input)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
 const id=results[0]!.data.notification.id;
 assert.equal(results[1]!.data.notification.id,id);
 assert.equal(calls.length,start+1);
 assert.equal(JSON.stringify(calls.at(-1)).includes(image.data),false);
 assert.equal((await sender.post(path,{...input,image:other})).status,409);
 assert.equal((await sender.post(path,{...input,image:undefined})).status,409);
 const inbox=(await recipient.get(path)).data;
 assert.equal(inbox.notifications[0].image_type,image.mime_type);
 assert.ok(JSON.stringify(inbox).length<1500);
 assert.deepEqual(await db.get("SELECT sum(byte_size) AS usage FROM attachment_usage WHERE owner_id=?",
  (await db.byUsername(sender.username))!.id),{usage:jpeg.length});
 const url=path+"/"+id+"/image";
 assert.equal((await sender.get(url)).status,404);
 const response=await app(new Request(base+url,{headers:{cookie:recipient.cookie}}));
 assert.match(response.headers.get("cache-control")!,/no-store/);
 assert.equal(response.headers.get("content-type"),image.mime_type);
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),jpeg);
 const send=await oauthToken(sender,"notifications:send"),read=await oauthToken(recipient,"notifications:read");
 const args={recipient_username:recipient.username,title:"New",message:"**Second**",image:other};
 assert.equal((await tool(read,"send_notification",args)).result.isError,true);
 const sent=await tool(send,"send_notification",args);
 assert.equal(sent.data.created,true);
 const get={notification_id:sent.data.id};
 for(const token of [send,await oauthToken(sender,"notifications:read"),await oauthToken(recipient,"lists:read")]){
  assert.equal((await tool(token,"get_notification",get)).result.isError,true);
 }
 const detail=await tool(read,"get_notification",get);
 assert.equal(detail.data.message,args.message);
 assert.deepEqual(detail.result.content[1],{type:"image",mimeType:other.mime_type,data:other.data});
 assert.equal(JSON.stringify((await tool(read,"list_notifications",{})).result).includes(other.data),false);
 const list=(await sender.get("/api/dashboard")).data.lists[0];
 const {item}=(await sender.post("/api/lists/"+list.id+"/items",{title:"Quota"})).data;
 await db.run(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<67)
 INSERT INTO attachments SELECT 'inboxquota'||x,?,'image/jpeg',307200,1,1,zeroblob(307200),'old' FROM n`,item.id);
 const before=calls.length;
 const full=await sender.post(path,{...input,idempotencyKey:crypto.randomUUID()});
 assert.equal(full.status,409);
 assert.equal(full.data.error,"attachment_limit");
 assert.equal((await sender.post(path,input)).data.created,false);
 assert.equal(calls.length,before);
 assert.equal((await recipient.get(path)).data.unread,2);
 assert.equal((await sender.post(path,{...input,idempotencyKey:crypto.randomUUID(),image:undefined})).status,201);
});

test("accepted friends without a shared list can send a private custom icon alongside a screenshot",async()=>{
 const sender=new Actor("icon_sender"),recipient=new Actor("icon_recipient"),stranger=new Actor("icon_stranger");
 for(const actor of [sender,recipient,stranger])assert.equal((await actor.register()).status,201);
 const senderId=(await db.byUsername(sender.username))!.id,recipientId=(await db.byUsername(recipient.username))!.id;
 const path="/api/notifications",screenshot=nearCapJpeg();
 const image={mime_type:"image/jpeg",data:Buffer.from(screenshot).toString("base64")};
 const iconImage={mime_type:"image/webp",data:Buffer.from(webp).toString("base64")};
 const input={recipientUsername:recipient.username,title:"Hej! ☕",message:"**Kawa** o 15?\nMam ciasto 🍰",
  icon:"custom",iconImage,image,idempotencyKey:crypto.randomUUID()};
 assert.equal((await sender.post("/api/friends",{username:recipient.username})).status,201);
 assert.equal((await sender.post(path,input)).status,403);
 assert.equal((await recipient.post("/api/friends/"+senderId+"/accept",{})).status,200);
 const start=calls.length;
 const rectangle={...iconImage,data:"UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAEAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA="};
 for(const invalid of [{iconImage:rectangle},{iconImage:undefined},{icon:"heart"}]){
  const rejected=await sender.post(path,{...input,...invalid});
  assert.equal(rejected.status,400);
  assert.equal(rejected.data.error,"invalid_icon");
 }
 const sent=await sender.post(path,input);
 assert.equal(sent.status,201);
 const id=sent.data.notification.id;
 assert.deepEqual(calls.slice(start),[{ids:[recipientId],payload:{
  title:`${sender.username}: ${input.title}`,body:input.message,icon:"custom",url:`/?notification=${id}&open=1`,tag:"message-"+id
 }}]);
 const replay=await sender.post(path,input);
 assert.equal(replay.status,200);
 assert.equal(replay.data.notification.id,id);
 const redSquare={...iconImage,data:"UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA="};
 for(const changed of [{iconImage:redSquare},{icon:"gift",iconImage:undefined}]){
  const conflict=await sender.post(path,{...input,...changed});
  assert.equal(conflict.status,409);
  assert.equal(conflict.data.error,"idempotency_conflict");
 }
 assert.deepEqual(await db.get("SELECT sum(byte_size) AS usage FROM attachment_usage WHERE owner_id=?",senderId),
  {usage:screenshot.length+webp.length});
 assert.equal((await recipient.request("/api/friends/"+senderId,"DELETE")).status,200);
 assert.equal((await sender.post(path,{...input,idempotencyKey:crypto.randomUUID()})).status,403);
 assert.equal(calls.length,start+1);
 const inbox=(await recipient.get(path)).data;
 assert.equal(inbox.unread,1);
 assert.equal(inbox.notifications[0].icon,"custom");
 assert.equal(inbox.notifications[0].image_type,image.mime_type);
 assert.equal(JSON.stringify(inbox).includes(iconImage.data),false);
 for(const [kind,mime,bytes] of [["icon",iconImage.mime_type,webp],["image",image.mime_type,screenshot]] as const){
  const url=path+"/"+id+"/"+kind;
  for(const actor of [sender,stranger])assert.equal((await actor.get(url)).status,404);
  const response=await app(new Request(base+url,{headers:{cookie:recipient.cookie}}));
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control")!,/no-store/);
  assert.equal(response.headers.get("content-type"),mime);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);
 }
});
