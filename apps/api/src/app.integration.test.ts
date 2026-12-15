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
import { jpeg, webp, nearCapJpeg } from "./test-support/images.js";
import { Store, storageLimits } from "./storage.js";

const base="http://localhost:3000";
const password="TestAccount2026!";
let mf:Miniflare,db:Store,app:ReturnType<typeof createApp>;

let registrationIp=0;
class Actor {
 cookie="";
 constructor(readonly username:string){}
 async request(path:string,method="GET",body?:unknown,extra:Record<string,string>={}){
  const req=new Request(base+path,{method,headers:{
   Origin:base,...(this.cookie?{Cookie:this.cookie}:{}),
   ...(body===undefined?{}:{"Content-Type":"application/json"}),
   ...extra
  },...(body===undefined?{}:{body:JSON.stringify(body)})});
  const res=await app(req);
  const cookie=res.headers.get("set-cookie");
  if(cookie)this.cookie=cookie.split(";")[0]!;
  const text=await res.text();
  let data:Record<string,any>={};
  if(text){try{data=JSON.parse(text);}catch{data={text};}}
  return {status:res.status,data,res};
 }
 post(path:string,value:unknown={}){return this.request(path,"POST",value);}
 patch(path:string,value:unknown){return this.request(path,"PATCH",value);}
 register(name=this.username){return this.request("/api/auth/register","POST",{username:this.username,password,displayName:name,remember:true},{"cf-connecting-ip":`198.18.2.${++registrationIp}`});}
}
before(async()=>{
 mf=createTestMiniflare("test-zachcianka", ["nodejs_compat"]);
 const d1=await mf.getD1Database("DB");
 const dir=join(dirname(fileURLToPath(import.meta.url)),"../migrations");
 const migrations=readdirSync(dir).filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort();
 assert.equal(new Set(migrations.map(name=>name.slice(0,4))).size,migrations.length,
  "Each D1 migration prefix must be unique; never reuse a deployed number.");
 for(const name of migrations){
  for(const statement of readFileSync(join(dir,name),"utf8").split(";").map(value=>value.trim()).filter(Boolean)){
   await d1.prepare(statement).run();
  }
 }
 db=new Store(d1 as unknown as D1Database);
 app=createApp({DB:d1 as unknown as D1Database});
});
after(async()=>{await mf.dispose();});

test("registration, cookie sessions, CSRF and validation",async()=>{
 const alice=new Actor("alice");
 assert.equal((await alice.register("Alice")).status,201);
 assert.equal((await alice.register("Alice")).status,409);
 const stranger=new Actor("anonymous");
 assert.equal((await stranger.request("/api/dashboard")).status,401);
 const lists=(await alice.request("/api/dashboard")).data.lists;
 assert.equal(lists.length,1);
 assert.equal(lists[0].kind,"wishes");
 const signed=await alice.request("/api/auth/me");
 assert.equal(signed.data.user.username,"alice");
 const sessionValue=alice.cookie.split("=")[1]!;
 const sessionHash=createHash("sha256").update(sessionValue).digest("hex");
 await db.run("UPDATE sessions SET expires_at=? WHERE token_hash=?",new Date(Date.now()+90*86400000).toISOString(),sessionHash);
 const renewed=await alice.request("/api/auth/me");
 assert.match(renewed.res.headers.get("set-cookie")??"",/Max-Age=34560000/);
 assert.equal((await alice.post("/api/lists",{name:"",kind:"shopping"})).status,400);
 assert.equal((await alice.post("/api/lists",{name:"New",kind:"shopping",intruder:"bad"})).status,400);
 assert.equal((await alice.request("/api/lists","POST",{name:"Malicious",kind:"shopping"},{Origin:"https://evil.example"})).status,403);
 const absentOrigin=await app(new Request(base+"/api/lists",{
  method:"POST",
  headers:{"content-type":"application/json",Cookie:alice.cookie},
  body:JSON.stringify({name:"Malicious",kind:"shopping"})
 }));
 assert.equal(absentOrigin.status,403);
 assert.equal((await alice.post("/api/auth/logout")).status,200);
 assert.equal((await alice.request("/api/dashboard")).status,401);
});

test("create shopping list with invitation is atomic, with validated permissions",async()=>{
 const owner=new Actor("newlistowner"),guest=new Actor("newlistguest");
 assert.equal((await owner.register("List Owner")).status,201);
 assert.equal((await guest.register("List Guest")).status,201);
 const initial=(await owner.request("/api/dashboard")).data.lists.length;
 assert.equal((await owner.post("/api/lists",{name:"Invalid recipient",kind:"shopping",shareWith:{username:"missingperson",role:"editor"}})).status,404);
 assert.equal((await owner.post("/api/lists",{name:"Not myself",kind:"shopping",shareWith:{username:"newlistowner",role:"editor"}})).status,400);
 assert.equal((await owner.post("/api/lists",{name:"No completer",kind:"shopping",shareWith:{username:"newlistguest",role:"completer"}})).status,400);
 assert.equal((await owner.request("/api/dashboard")).data.lists.length,initial);
 const response=await owner.post("/api/lists",{name:"Shared groceries",kind:"shopping",emoji:"🛒",shareWith:{username:"newlistguest",role:"editor"}});
 assert.equal(response.status,201);
 const list=response.data.list;
 assert.equal(list.name,"Shared groceries");
 const invitations=(await guest.request("/api/dashboard")).data.invitations;
 const invitation=invitations.find((entry:{list_id:string})=>entry.list_id===list.id);
 assert.ok(invitation);
 assert.equal(invitation.role,"editor");
 assert.equal((await guest.post(`/api/invitations/${invitation.id}/accept`)).status,200);
 const detail=(await guest.request(`/api/lists/${list.id}`)).data;
 assert.equal(detail.list.role,"editor");
});

test("shared wishes, shopping, permissions, archive and notes in Cloudflare D1",async()=>{
 const alice=new Actor("alice"),bob=new Actor("bob");
 await alice.post("/api/auth/login",{username:"alice",password,remember:true});
 assert.equal((await bob.register("Bob")).status,201);
 const wishlist=(await alice.request("/api/dashboard")).data.lists[0];
 const id=wishlist.id as string;
 const created=(await alice.post(`/api/lists/${id}/items`,{title:"Kinder Bueno",emoji:"🍫",note:"White",priority:3,dueDate:"2026-11-01",notify:false})).data.item;
 assert.equal(created.title,"Kinder Bueno");
 assert.equal((await bob.request(`/api/lists/${id}`)).status,404);
 assert.equal((await bob.post(`/api/lists/${id}/items`,{title:"intruder"})).status,404);
 assert.equal((await alice.post(`/api/lists/${id}/invite`,{username:"bob",role:"viewer"})).status,201);
 const invitation=(await bob.request("/api/dashboard")).data.invitations[0];
 assert.equal((await bob.post(`/api/invitations/${invitation.id}/accept`)).status,200);
 assert.equal((await bob.post(`/api/invitations/${invitation.id}/accept`)).status,404);
 assert.equal((await bob.request(`/api/lists/${id}`)).data.items.length,1);
 assert.equal((await bob.post(`/api/lists/${id}/items`,{title:"unauthorized"})).status,403);
 assert.equal((await bob.post(`/api/lists/${id}/notes`,{body:"unauthorized"})).status,403);
 assert.equal((await bob.patch(`/api/lists/${id}`,{archived:true})).status,403);
 const shopping=(await alice.post("/api/lists",{name:"Groceries",kind:"shopping",emoji:"🛒"})).data.list;
 const note=(await alice.post(`/api/lists/${shopping.id}/notes`,{title:"Dinner",body:"**Tomatoes**\n- Pasta",color:"pink"})).data.note;
 assert.equal(note.color,"pink");
 const savedLegacy=await alice.patch(`/api/notes/${note.id}`,{body:"Fresh tomatoes",expectedRevision:note.revision});
 assert.equal(savedLegacy.status,200);
 assert.equal(savedLegacy.data.note.scope,"list");
 assert.equal(savedLegacy.data.note.can_edit,1);
 const renamedLegacy=await alice.patch(`/api/notes/${note.id}`,{title:"Dinner renamed",expectedRevision:savedLegacy.data.note.revision});
 assert.equal(renamedLegacy.status,200);
 assert.equal(renamedLegacy.data.note.body,"Fresh tomatoes");
 assert.equal(renamedLegacy.data.note.can_edit,1);
 const product=(await alice.post(`/api/lists/${shopping.id}/items`,{title:"Pasta",priority:2,notify:false})).data.item;
 const firstCheck=(await alice.patch(`/api/items/${product.id}`,{completed:true})).data.item.completed_at;
 assert.ok(firstCheck);
 await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal((await alice.patch(`/api/items/${product.id}`,{completed:true})).data.item.completed_at,firstCheck);
 assert.equal((await alice.patch(`/api/items/${product.id}`,{completed:false})).data.item.completed_at,null);
 const batch=await import("effect/Effect");
 const {ZachciankaService,itemInput}=await import("./services.js");
 const service=new ZachciankaService(db);
 const inputs=[{title:"Milk"},{title:"Eggs"}].map(i=>itemInput.parse(i));
 const user=(await db.byUsername("alice"))!;
 const added=await batch.runPromise(service.createItemsBatch(user,shopping.id,inputs));
 assert.equal(added.items.length,2);
 assert.equal((await alice.request(`/api/lists/${shopping.id}`)).data.items.length,3);
 assert.equal((await alice.patch(`/api/lists/${shopping.id}`,{archived:true})).status,200);
 assert.equal((await alice.post(`/api/lists/${shopping.id}/items`,{title:"not allowed"})).status,403);
 assert.equal((await alice.patch(`/api/lists/${shopping.id}`,{archived:false})).status,200);
 assert.equal((await alice.request(`/api/lists/${shopping.id}`)).data.notes[0].body,"Fresh tomatoes");
 assert.equal((await bob.post(`/api/lists/${id}/leave`)).status,200);
 assert.equal((await bob.request(`/api/lists/${id}`)).status,404);
 assert.equal((await alice.patch(`/api/lists/${shopping.id}`,{archived:true})).status,200);
 assert.equal((await alice.request(`/api/lists/${shopping.id}`,"DELETE")).status,200);
 assert.equal((await alice.request(`/api/lists/${shopping.id}`)).status,404);
});

test("wishlist invites default to fulfill-only and owners can change existing member access",async()=>{
 const owner=new Actor("roleowner"),guest=new Actor("roleguest"),observer=new Actor("roleobserver");
 assert.equal((await owner.register("Owner")).status,201);
 assert.equal((await guest.register("Guest")).status,201);
 assert.equal((await observer.register("Observer")).status,201);
 const list=(await owner.request("/api/dashboard")).data.lists[0];
 const id=list.id as string;
 const wish=(await owner.post(`/api/lists/${id}/items`,{title:"A surprise",emoji:"🎁"})).data.item;
 assert.equal((await owner.post(`/api/lists/${id}/invite`,{username:"roleguest"})).status,201);
 const invited=(await guest.request("/api/dashboard")).data.invitations[0];
 assert.equal(invited.role,"viewer");
 assert.equal(invited.can_complete,1);
 assert.equal((await guest.post(`/api/invitations/${invited.id}/accept`)).status,200);
 const member=(await guest.request(`/api/lists/${id}`)).data.list;
 assert.equal(member.role,"viewer");
 assert.equal(member.can_complete,1);
 assert.equal((await guest.post(`/api/lists/${id}/items`,{title:"Forbidden"})).status,403);
 assert.equal((await guest.post(`/api/lists/${id}/notes`,{body:"Forbidden"})).status,403);
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{title:"Not allowed"})).status,403);
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{completed:true,note:"Sneaky"})).status,403);
 assert.equal((await guest.patch(`/api/items/${wish.id}/pin`,{pinned:true})).status,403);
 const fulfilled=(await guest.patch(`/api/items/${wish.id}`,{completed:true})).data.item.completed_at;
 assert.ok(fulfilled);
 await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{completed:true})).data.item.completed_at,fulfilled);
 assert.equal((await owner.request(`/api/lists/${id}`)).data.items[0].completed_at,fulfilled);
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{completed:false})).status,200);
 assert.equal((await owner.request(`/api/lists/${id}`)).data.items[0].completed_at,null);
 const guestId=(await guest.request("/api/auth/me")).data.user.id as string;
 const ownerId=(await owner.request("/api/auth/me")).data.user.id as string;
 assert.equal((await guest.patch(`/api/lists/${id}/members/${guestId}`,{role:"editor"})).status,403);
 assert.equal((await owner.patch(`/api/lists/${id}/members/${ownerId}`,{role:"viewer"})).status,403);
 assert.equal((await owner.patch(`/api/lists/${id}/members/${guestId}`,{role:"viewer"})).status,200);
 assert.equal((await guest.request(`/api/lists/${id}`)).data.list.can_complete,0);
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{completed:true})).status,403);
 assert.equal((await owner.patch(`/api/lists/${id}/members/${guestId}`,{role:"completer"})).status,200);
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{completed:true})).status,200);
 assert.equal((await owner.patch(`/api/lists/${id}/members/${guestId}`,{role:"editor"})).status,200);
 assert.equal((await guest.patch(`/api/items/${wish.id}`,{title:"Edited with permission"})).status,200);
 assert.equal((await owner.post(`/api/lists/${id}/invite`,{username:"roleobserver",role:"viewer"})).status,201);
 const observerInvitation=(await observer.request("/api/dashboard")).data.invitations[0];
 assert.equal(observerInvitation.can_complete,0);
 await observer.post(`/api/invitations/${observerInvitation.id}/accept`);
 assert.equal((await observer.patch(`/api/items/${wish.id}`,{completed:false})).status,403);
 const shopping=(await owner.post("/api/lists",{name:"Shared shopping",kind:"shopping",emoji:"🛒"})).data.list;
 assert.equal((await owner.post(`/api/lists/${shopping.id}/invite`,{username:"roleobserver",role:"completer"})).status,400);
 assert.equal((await owner.patch(`/api/lists/${shopping.id}/members/${guestId}`,{role:"completer"})).status,400);
 assert.equal((await owner.post(`/api/lists/${shopping.id}/invite`,{username:"roleguest"})).status,201);
 const shoppingInvite=(await guest.request("/api/dashboard")).data.invitations[0];
 assert.equal(shoppingInvite.role,"editor");
 assert.equal(shoppingInvite.can_complete,0);
});

test("emoji REST validation preserves values and notifications require opt-in",async()=>{
 const alice=new Actor("alice");
 await alice.post("/api/auth/login",{username:"alice",password,remember:true});
 const list=(await alice.post("/api/lists",{name:"Emoji validation",kind:"checklist",emoji:"✓"})).data.list;
 const item=(await alice.post(`/api/lists/${list.id}/items`,{title:"Family",emoji:"👨‍👩‍👧‍👦",note:"Keep this note",priority:3,dueDate:"2026-11-01"})).data.item;
 assert.equal(item.emoji,"👨‍👩‍👧‍👦");
 for(const emoji of ["", "abc", "😀😀", "🇵", "👨‍", "👍🏽🏽", "a".repeat(65)]){
  assert.equal((await alice.post("/api/lists",{name:"Invalid",emoji})).status,400);
  assert.equal((await alice.patch(`/api/lists/${list.id}`,{emoji})).status,400);
  assert.equal((await alice.post(`/api/lists/${list.id}/items`,{title:"Invalid",emoji})).status,400);
  assert.equal((await alice.patch(`/api/items/${item.id}`,{emoji})).status,400);
 }
 assert.equal((await alice.patch(`/api/items/${item.id}`,{title:"Still family"})).status,200);
 const preserved=(await alice.request(`/api/lists/${list.id}`)).data.items[0];
 assert.equal(preserved.emoji,"👨‍👩‍👧‍👦");
 assert.equal(preserved.note,"Keep this note");
 assert.equal(preserved.priority,3);
 assert.equal(preserved.due_date,"2026-11-01");
 assert.equal((await alice.request(`/api/lists/${list.id}`)).data.list.emoji,"✓");
 const {runPromise}=await import("effect/Effect");
 const {ZachciankaService,itemInput}=await import("./services.js");
 const service=new ZachciankaService(db),user=(await db.byUsername("alice"))!;
 for(const [input,expected] of [[{title:"Default"},false],[{title:"Silent",notify:false},false],[{title:"Opt-in",notify:true},true]] as const){
  const result=await runPromise(service.createItem(user,list.id,itemInput.parse(input)));
  assert.equal(result.shouldNotify,expected);
 }
});


test("pair notes sync, rename without replacing body, conflict and isolation",async()=>{
 const alpha=new Actor("notesalpha"),beta=new Actor("notesbeta"),outsider=new Actor("notesstranger");
 assert.equal((await alpha.register()).status,201);
 assert.equal((await beta.register()).status,201);
 assert.equal((await outsider.register()).status,201);
 const own=(await alpha.request("/api/dashboard")).data.lists[0];
 const betaId=(await db.byUsername(beta.username))!.id;
 const oldNote=(await alpha.post(`/api/lists/${own.id}/notes`,{title:"Old private",body:"Kept forever",color:"blue"})).data.note;
 assert.equal(oldNote.revision,1);
 assert.equal((await beta.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===oldNote.id),false);
 assert.equal((await alpha.post("/api/notes",{partnerId:betaId,title:"Not linked"})).status,404);
 assert.equal((await alpha.post(`/api/lists/${own.id}/invite`,{username:beta.username,role:"viewer"})).status,201);
 const invitation=(await beta.request("/api/dashboard")).data.invitations[0];
 assert.equal((await beta.post(`/api/invitations/${invitation.id}/accept`)).status,200);
 // Legacy notes on a shared list become readable, without moving or deleting them.
 const betaFeed=(await beta.request("/api/notes")).data;
 assert.ok(betaFeed.notes.some((n:{id:string})=>n.id===oldNote.id));
 assert.equal(betaFeed.notes.find((n:{id:string})=>n.id===oldNote.id).can_edit,0);
 assert.equal((await beta.patch(`/api/notes/${oldNote.id}`,{title:"Forbidden",expectedRevision:1})).status,403);
 // Note authoring is symmetric even when the wishes list role is viewer.
 const created=await beta.post("/api/notes",{partnerId:(await db.byUsername(alpha.username))!.id,title:"Together",body:"Keep this text",color:"pink"});
 assert.equal(created.status,201);
 const note=created.data.note;
 assert.equal(note.scope,"shared");
 assert.equal(note.revision,1);
 assert.equal((await alpha.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),true);
 assert.equal((await outsider.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),false);
 assert.equal((await outsider.patch(`/api/notes/${note.id}`,{title:"Stolen",expectedRevision:1})).status,404);
 assert.equal((await outsider.request(`/api/notes/${note.id}?revision=1`,"DELETE")).status,404);
 const renamed=await alpha.patch(`/api/notes/${note.id}`,{title:"Renamed ✨",expectedRevision:1});
 assert.equal(renamed.status,200);
 assert.equal(renamed.data.note.body,"Keep this text");
 assert.equal(renamed.data.note.revision,2);
 assert.equal((await beta.request("/api/notes")).data.notes.find((n:{id:string})=>n.id===note.id).title,"Renamed ✨");
 assert.equal((await beta.patch(`/api/notes/${note.id}`,{body:"Old overwrite",expectedRevision:1})).status,409);
 assert.equal((await alpha.request(`/api/notes/${note.id}?revision=1`,"DELETE")).status,409);
 const results=await Promise.all([
  alpha.patch(`/api/notes/${note.id}`,{body:"A",expectedRevision:2}),
  beta.patch(`/api/notes/${note.id}`,{body:"B",expectedRevision:2})
 ]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const latest=(await alpha.request("/api/notes")).data.notes.find((n:{id:string})=>n.id===note.id);
 assert.ok(["A","B"].includes(latest.body));
 assert.equal(latest.revision,3);
 assert.equal((await beta.request(`/api/notes/${note.id}?revision=3`,"DELETE")).status,200);
 assert.equal((await alpha.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),false);
 assert.equal((await alpha.request("/api/notes")).data.notes.find((n:{id:string})=>n.id===oldNote.id).body,"Kept forever");
});


test("pair membership revocation hides notes without destroying history",async()=>{
 const a=new Actor("pairrevokea"),b=new Actor("pairrevokeb"),c=new Actor("pairrevokec");
 for(const actor of [a,b,c])assert.equal((await actor.register()).status,201);
 const list=(await a.request("/api/dashboard")).data.lists[0];
 const pair=async(actor:Actor,role:"viewer"|"editor")=>{
  await a.post(`/api/lists/${list.id}/invite`,{username:actor.username,role});
  const invitation=(await actor.request("/api/dashboard")).data.invitations[0];
  assert.equal((await actor.post(`/api/invitations/${invitation.id}/accept`)).status,200);
 };
 await pair(b,"viewer");
 const aId=(await db.byUsername(a.username))!.id,bId=(await db.byUsername(b.username))!.id;
 const note=(await a.post("/api/notes",{partnerId:bId,title:"Pair secret",body:"No third person"})).data.note;
 await pair(c,"viewer");
 assert.equal((await c.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),false);
 assert.equal((await c.patch(`/api/notes/${note.id}`,{title:"No",expectedRevision:1})).status,404);
 assert.equal((await a.post(`/api/lists/${list.id}/members`,{userId:bId})).status,200);
 assert.equal((await a.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),false);
 assert.equal((await b.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),false);
 assert.equal((await b.patch(`/api/notes/${note.id}`,{title:"Revoked",expectedRevision:1})).status,404);
 // Reestablishing the same pair restores their saved notes; the rows were never deleted.
 await pair(b,"editor");
 assert.equal((await b.request("/api/notes")).data.notes.find((n:{id:string})=>n.id===note.id).body,"No third person");
 assert.equal((await c.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id),false);
 assert.equal((await a.request("/api/notes")).data.people.some((p:{id:string})=>p.id===aId),false);
});

test("OpenUI wish descriptions survive metadata edits, render to viewers, and convert explicitly to Markdown",async()=>{
 const owner=new Actor("richwishowner26"),viewer=new Actor("richwishviewer26");
 assert.equal((await owner.register()).status,201);
 assert.equal((await viewer.register()).status,201);
 const wishList=(await owner.request("/api/dashboard")).data.lists.find((list:{kind:string})=>list.kind==="wishes");
 assert.ok(wishList);
 const rich=[
  {type:"lead",text:"Deska z drewna, bez zbędnych dodatków"},
  {type:"card",title:"Materiał",text:"Drewno klonowe",url:"https://example.org/maple"},
  {type:"table",title:"Porównanie",headers:["Rodzaj","Cecha"],rows:[["Klon","Gładki"],["Dąb","Twardy"]]},
  {type:"gallery",images:[{url:"https://images.example.org/maple.jpg",alt:"Klon"},{url:"https://images.example.org/oak.jpg",alt:"Dąb"}]},
  {type:"checklist",title:"Zakup",items:["Bez lakieru","Zaokrąglone krawędzie"]}
 ];
 const create=await owner.post(`/api/lists/${wishList.id}/items`,{title:"Deska drewniana",emoji:"🪵",rich});
 assert.equal(create.status,201,JSON.stringify(create.data));
 const item=create.data.item;
 assert.match(item.rich_content,/NoteCard/);
 assert.match(item.rich_content,/NoteTable/);
 assert.match(item.rich_content,/NoteGallery/);
 assert.match(item.rich_content,/NoteChecklist/);
 assert.match(item.note,/\| Rodzaj \| Cecha \|/);
 assert.match(item.note,/- \[ \] Bez lakieru/);
 const changed=await owner.patch(`/api/items/${item.id}`,{priority:3,title:"Deska z klonu",note:item.note});
 assert.equal(changed.status,200);
 assert.equal(changed.data.item.rich_content,item.rich_content);
 assert.equal(changed.data.item.note,item.note);

 await owner.post(`/api/lists/${wishList.id}/invite`,{username:viewer.username,role:"viewer"});
 const invite=(await viewer.request("/api/dashboard")).data.invitations[0];
 assert.equal((await viewer.post(`/api/invitations/${invite.id}/accept`)).status,200);
 const shared=await viewer.request(`/api/lists/${wishList.id}`);
 assert.equal(shared.data.items.find((value:{id:string})=>value.id===item.id).rich_content,item.rich_content);
 assert.equal((await viewer.patch(`/api/items/${item.id}`,{rich:[{type:"paragraph",text:"no"}]})).status,403);

 const invalidImage=await owner.patch(`/api/items/${item.id}`,{rich:[{type:"image",url:"http://localhost/unsafe",alt:"no"}]});
 assert.equal(invalidImage.status,400);
 const invalidTable=await owner.patch(`/api/items/${item.id}`,{rich:[{type:"table",headers:["A","B"],rows:[["one"]]}]});
 assert.equal(invalidTable.status,400);
 assert.equal((await owner.patch(`/api/items/${item.id}`,{priority:1})).data.item.rich_content,item.rich_content);

 const shopping=(await owner.post("/api/lists",{name:"Groceries only",kind:"shopping",emoji:"🛒"})).data.list;
 assert.equal((await owner.post(`/api/lists/${shopping.id}/items`,{title:"Milk",emoji:"🥛",rich:[{type:"paragraph",text:"Rich milk"}]})).status,201);

 const simple=await owner.patch(`/api/items/${item.id}`,{note:"Simple fallback text"});
 assert.equal(simple.status,200);
 assert.equal(simple.data.item.note,"Simple fallback text");
 assert.equal(simple.data.item.rich_content,null);
 const restored=await owner.patch(`/api/items/${item.id}`,{rich:[{type:"card",title:"Drewno",text:"Naturalne"}]});
 assert.match(restored.data.item.rich_content,/NoteCard/);
 assert.match(restored.data.item.note,/Naturalne/);
 const cleared=await owner.patch(`/api/items/${item.id}`,{rich:null});
 assert.equal(cleared.data.item.rich_content,null);
 assert.match(cleared.data.item.note,/Naturalne/);
});

test("OpenUI rich notes preserve photos and recipes for both partners",async()=>{
 const creator=new Actor("richcreator"),partner=new Actor("richpartner"),outsider=new Actor("richoutsider");
 await creator.register();await partner.register();await outsider.register();
 const list=(await creator.request("/api/dashboard")).data.lists[0];
 const partnerId=(await db.byUsername(partner.username))!.id;
 assert.equal((await creator.post("/api/notes",{partnerId,title:"Cannot share",rich:[{type:"heading",text:"Hi"}]})).status,404);
 await creator.post(`/api/lists/${list.id}/invite`,{username:partner.username,role:"viewer"});
 const invitation=(await partner.request("/api/dashboard")).data.invitations[0];
 await partner.post(`/api/invitations/${invitation.id}/accept`);
 for(const bad of ["http://example.org/image.jpg","https://localhost/photo.jpg","https://localhost./photo.jpg","https://printer/photo.jpg","https://127.0.0.1/a.png","javascript:alert(1)"]){
  const response=await creator.post("/api/notes",{partnerId,title:"Bad photo",rich:[{type:"image",url:bad,alt:"Unsafe"}]});
  assert.equal(response.status,400,bad);
 }
 const photo="https://images.example.org/ciabatta.jpg";
 const rich=[
  {type:"lead",text:"Chrupiąca ciabatta z mozzarellą",meta:"15 min · 2 osoby"},
  {type:"image",url:photo,alt:"Ciabatta z pomidorami",caption:"Efekt końcowy"},
  {type:"ingredients",items:["1 ciabatta","200 g mozzarelli","pomidorki cherry"]},
  {type:"steps",items:["Podpiecz ciabattę","Dodaj mozzarellę i pomidory"]},
  {type:"tip",text:"Skrop oliwą tuż przed podaniem."}
 ];
 const created=await creator.post("/api/notes",{partnerId,title:"🥖 Ciabatta",color:"pink",rich});
 assert.equal(created.status,201);
 const note=created.data.note;
 assert.equal(note.scope,"shared");
 assert.equal(note.cover_url,photo);
 assert.match(note.rich_content,/root = NotePage\(/);
 assert.match(note.rich_content,/NoteImage\(/);
 assert.match(note.body,/Podpiecz ciabattę/);
 assert.ok((await partner.request("/api/notes")).data.notes.some((n:{id:string;rich_content:string})=>n.id===note.id&&n.rich_content===note.rich_content));
 assert.ok(!(await outsider.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===note.id));
 assert.equal((await outsider.patch(`/api/notes/${note.id}`,{expectedRevision:1,title:"Wrong"})).status,404);
 const rename=await partner.patch(`/api/notes/${note.id}`,{expectedRevision:1,title:"Bruschetta"});
 assert.equal(rename.status,200);
 assert.equal(rename.data.note.rich_content,note.rich_content);
 assert.equal(rename.data.note.cover_url,photo);
 assert.equal((await creator.patch(`/api/notes/${note.id}`,{expectedRevision:1,body:"Stale"})).status,409);
 const edited=await creator.patch(`/api/notes/${note.id}`,{expectedRevision:2,rich:[
  {type:"heading",text:"Nowa wersja"},{type:"image",url:photo,alt:"Nowe zdjęcie"}
 ]});
 assert.equal(edited.status,200);
 assert.match(edited.data.note.rich_content,/Nowa wersja/);
 const toPlain=await creator.patch(`/api/notes/${note.id}`,{expectedRevision:3,body:"Zwykły Markdown"});
 assert.equal(toPlain.status,200);
 assert.equal(toPlain.data.note.rich_content,null);
 assert.equal(toPlain.data.note.cover_url,null);
 assert.equal((await partner.request("/api/notes")).data.notes.find((n:{id:string})=>n.id===note.id).body,"Zwykły Markdown");
 const asList=await creator.post(`/api/lists/${list.id}/notes`,{title:"Rich list",rich:[{type:"heading",text:"Works on lists too"}]});
 assert.equal(asList.status,201);
 assert.match(asList.data.note.rich_content,/NoteHeading/);
 assert.equal((await partner.request(`/api/lists/${list.id}`)).data.notes.find((n:{id:string})=>n.id===asList.data.note.id).rich_content,asList.data.note.rich_content);
});

test("account-specific Notify preference persists across login and separate sessions",async()=>{
 const a=new Actor("prefsalice"),secondDevice=new Actor("prefsalice"),b=new Actor("prefsbob");
 assert.equal((await a.register()).data.user.notifyNewWishes,false);
 assert.equal((await b.register()).data.user.notifyNewWishes,false);
 assert.equal((await secondDevice.post("/api/auth/login",{username:a.username,password,remember:true})).status,200);
 const saved=await a.patch("/api/settings",{notifyNewWishes:true});
 assert.equal(saved.status,200);
 assert.equal(saved.data.user.notifyNewWishes,true);
 assert.equal((await secondDevice.request("/api/auth/me")).data.user.notifyNewWishes,true);
 assert.equal((await b.request("/api/auth/me")).data.user.notifyNewWishes,false);
 assert.equal((await a.patch("/api/settings",{notifyNewWishes:"true"})).status,400);
 assert.equal((await a.patch("/api/settings",{theme:"dark"})).data.user.notifyNewWishes,true);
 assert.equal((await secondDevice.patch("/api/settings",{notifyNewWishes:false})).data.user.notifyNewWishes,false);
 assert.equal((await a.request("/api/auth/me")).data.user.notifyNewWishes,false);
 await a.post("/api/auth/logout");
 assert.equal((await a.post("/api/auth/login",{username:a.username,password,remember:true})).data.user.notifyNewWishes,false);
});

test("OAuth PKCE one-time code, scoped MCP tools and refresh rotation",async()=>{
 const alice=new Actor("alice");
 await alice.post("/api/auth/login",{username:"alice",password,remember:true});
 assert.equal((await alice.request("/.well-known/oauth-protected-resource/mcp")).data.resource,base+"/mcp");
 const metadata=(await alice.request("/.well-known/oauth-authorization-server")).data;
 assert.equal(metadata.issuer,base);
 assert.ok(metadata.scopes_supported.includes("offline_access"));
 const callback="http://localhost:15999/callback";
 assert.equal((await alice.post("/oauth/register",{client_name:"ChatGPT",redirect_uris:["https://evil.example/cb"]})).status,400);
 const official=await alice.post("/oauth/register",{client_name:"ChatGPT",redirect_uris:["https://chatgpt.com/connector_platform_oauth_redirect"]});
 assert.deepEqual((await alice.request(`/oauth/client?${new URLSearchParams({client_id:official.data.client_id,redirect_uri:"https://chatgpt.com/connector_platform_oauth_redirect"})}`)).data,
  {clientName:"ChatGPT",redirectHost:"chatgpt.com",verified:true,local:false});
 const unknown=await alice.post("/oauth/register",{client_name:"Lists helper",redirect_uris:["https://evil.example/cb"]});
 assert.deepEqual((await alice.request(`/oauth/client?${new URLSearchParams({client_id:unknown.data.client_id,redirect_uri:"https://evil.example/cb"})}`)).data,
  {clientName:"Lists helper",redirectHost:"evil.example",verified:false,local:false});
 assert.equal((await alice.request(`/oauth/client?${new URLSearchParams({client_id:unknown.data.client_id,redirect_uri:callback})}`)).status,400);
 const registered=await alice.post("/oauth/register",{client_name:"Local test client",redirect_uris:[callback],token_endpoint_auth_method:"none"});
 assert.equal(registered.status,201);
 const clientId=registered.data.client_id as string;
 assert.equal((await alice.request(`/oauth/client?${new URLSearchParams({client_id:clientId,redirect_uri:callback})}`)).data.local,true);
 const verifier="A".repeat(64),challenge=createHash("sha256").update(verifier).digest("base64url");
 const params={client_id:clientId,redirect_uri:callback,response_type:"code",code_challenge:challenge,
  code_challenge_method:"S256",scope:"lists:read lists:write offline_access",resource:base+"/mcp",state:"test"};
 assert.equal((await alice.request("/oauth/authorize?"+new URLSearchParams(params))).status,302);
 const formRequest=async(decision:string,scope=params.scope)=>{
  const req=new Request(base+"/oauth/authorize",{method:"POST",headers:{
   Origin:base,Cookie:alice.cookie,"content-type":"application/x-www-form-urlencoded"
  },body:new URLSearchParams({...params,scope,decision})});
  return app(req);
 };
 const denied=await formRequest("deny");
 assert.equal(denied.status,303);
 assert.equal(new URL(denied.headers.get("Location")!).searchParams.get("error"),"access_denied");
 const accepted=await formRequest("approve");
 assert.equal(accepted.status,303);
 const code=new URL(accepted.headers.get("Location")!).searchParams.get("code")!;
 async function exchange(proof:string,rawCode=code){
  const response=await app(new Request(base+"/oauth/token",{method:"POST",
   headers:{"content-type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({grant_type:"authorization_code",client_id:clientId,code:rawCode,
    code_verifier:proof,redirect_uri:callback,resource:base+"/mcp"})}));
  return {status:response.status,body:await response.json() as Record<string,any>};
 }
 assert.equal((await exchange("B".repeat(64))).status,400);
 const granted=await exchange(verifier);
 assert.equal(granted.status,200);
 assert.equal((await exchange(verifier)).status,400);
 const unauthorized=await app(new Request(base+"/mcp",{method:"POST"}));
 assert.equal(unauthorized.status,401);
 assert.match(unauthorized.headers.get("WWW-Authenticate")??"",/resource_metadata=/);
 async function mcp(method:string,params:Record<string,unknown>,bearer=granted.body.access_token){
  const response=await app(new Request(base+"/mcp",{
   method:"POST",
   headers:{"content-type":"application/json","accept":"application/json, text/event-stream",
    "mcp-protocol-version":"2025-11-25","authorization":`Bearer ${bearer}`},
   body:JSON.stringify({jsonrpc:"2.0",id:13,method,params})
  }));
  const raw=await response.text();
  const value=response.headers.get("Content-Type")?.includes("text/event-stream")
   ? raw.split("\n").find(v=>v.startsWith("data: "))?.slice(6)??"{}"
   : raw;
  return {status:response.status,payload:JSON.parse(value) as Record<string,any>};
 }
 const init=await mcp("initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"test",version:"1.0"}});
 assert.equal(init.status,200);
 assert.match(init.payload.result.instructions,/OpenUI IS SUPPORTED/);
 const available=await mcp("tools/list",{});
 const addSchema=available.payload.result.tools.find((tool:{name:string})=>tool.name==="add_items");
 assert.match(addSchema.description,/OpenUI/);
 assert.match(JSON.stringify(addSchema.inputSchema),/rich/);
 assert.match(available.payload.result.tools.find((tool:{name:string})=>tool.name==="update_item").description,/rich/);
 assert.ok(available.payload.result.tools.some((tool:{name:string})=>tool.name==="add_items"));
 assert.ok(available.payload.result.tools.some((tool:{name:string})=>tool.name==="create_shared_rich_note"));
 const allLists=JSON.parse((await mcp("tools/call",{name:"list_lists",arguments:{}})).payload.result.content[0].text);
 const wishListId=allLists.find((list:{kind:string})=>list.kind==="wishes")?.id;
 assert.ok(wishListId);
 const createdRich=await mcp("tools/call",{name:"add_items",arguments:{list_id:wishListId,notify:false,operation_id:"openui-wish-api-test-01",items:[{title:"Rich lamp",emoji:"💡",rich:[{type:"card",title:"LED",text:"Warm white"}]}]}});
 assert.notEqual(createdRich.payload.result.isError,true);
 const richDetail=await mcp("tools/call",{name:"get_list",arguments:{list_id:wishListId}});
 assert.match(JSON.parse(richDetail.payload.result.content[0].text).items.find((item:{title:string})=>item.title==="Rich lamp").rich_content,/NoteCard/);
 const listed=await mcp("tools/call",{name:"list_lists",arguments:{}});
 const listId=(JSON.parse(listed.payload.result.content[0].text) as {id:string}[])[0]!.id;
 const expectedBobId=(await db.byUsername("bob"))!.id;
 const bobActor=new Actor("bob");
 await bobActor.post("/api/auth/login",{username:"bob",password,remember:true});
 assert.equal((await alice.post(`/api/lists/${listId}/invite`,{username:"bob",role:"viewer"})).status,201);
 const bobInvite=(await bobActor.request("/api/dashboard")).data.invitations[0];
 assert.equal((await bobActor.post(`/api/invitations/${bobInvite.id}/accept`)).status,200);
 const partners=await mcp("tools/call",{name:"list_notes",arguments:{}});
 assert.ok(JSON.parse(partners.payload.result.content[0].text).people.some((person:{id:string})=>person.id===expectedBobId));
 const added=await mcp("tools/call",{name:"add_items",arguments:{
  list_id:listId,items:[{title:"Tomato",emoji:"🍅",note:"",priority:2,dueDate:null}]
 }});
 assert.equal(JSON.parse(added.payload.result.content[0].text).added,1);
 const addedItem=JSON.parse(added.payload.result.content[0].text).items[0];
 for(const emoji of ["words","😀😀","👨‍"]){
  const invalidAdd=await mcp("tools/call",{name:"add_items",arguments:{list_id:listId,items:[{title:"Invalid emoji",emoji}]}});
  assert.equal(invalidAdd.payload.result?.isError===true||!!invalidAdd.payload.error,true);
  const invalidEdit=await mcp("tools/call",{name:"update_item",arguments:{item_id:addedItem.id,changes:{emoji}}});
  assert.equal(invalidEdit.payload.result?.isError===true||!!invalidEdit.payload.error,true);
 }
 const validEdit=await mcp("tools/call",{name:"update_item",arguments:{item_id:addedItem.id,changes:{emoji:"👍🏽"}}});
 assert.equal(JSON.parse(validEdit.payload.result.content[0].text).emoji,"👍🏽");
 const sticky=await mcp("tools/call",{name:"add_sticky_note",arguments:{list_id:listId,note:{title:"Original",body:"Untouched Markdown",color:"yellow"}}});
 const stickyCreated=JSON.parse(sticky.payload.result.content[0].text);
 const stickyId=stickyCreated.id;
 // A cached older MCP client cannot update without a revision; no content is overwritten.
 const legacyEdit=await mcp("tools/call",{name:"edit_sticky_note",arguments:{note_id:stickyId,changes:{title:"Stale client",body:"Old content"}}});
 assert.equal(legacyEdit.payload.result?.isError===true||!!legacyEdit.payload.error,true);
 assert.equal((await db.get<{body:string,title:string}>("SELECT body,title FROM notes WHERE id=?",stickyId))?.body,"Untouched Markdown");
 const rename=await mcp("tools/call",{name:"edit_sticky_note",arguments:{note_id:stickyId,changes:{title:"From MCP",expectedRevision:stickyCreated.revision}}});
 assert.equal(JSON.parse(rename.payload.result.content[0].text).title,"From MCP");
 assert.equal(JSON.parse(rename.payload.result.content[0].text).body,"Untouched Markdown");
 const staleEdit=await mcp("tools/call",{name:"edit_sticky_note",arguments:{note_id:stickyId,changes:{body:"Stale Markdown",expectedRevision:stickyCreated.revision}}});
 assert.equal(staleEdit.payload.result?.isError===true||!!staleEdit.payload.error,true);
 assert.equal((await db.get<{body:string}>("SELECT body FROM notes WHERE id=?",stickyId))?.body,"Untouched Markdown");
 const sharedRich=await mcp("tools/call",{name:"create_shared_rich_note",arguments:{
  partner_id:expectedBobId,
  note:{title:"AI recipe",color:"green",rich:[
   {type:"image",url:"https://images.example.org/ciabatta.jpg",alt:"Ciabatta"},
   {type:"ingredients",items:["Ciabatta","Olive oil"]},
   {type:"steps",items:["Toast bread","Add tomatoes"]}
  ]}
 }});
 assert.notEqual(sharedRich.payload.result.isError,true);
 const sharedNote=JSON.parse(sharedRich.payload.result.content[0].text);
 assert.equal(sharedNote.scope,"shared");
 assert.match(sharedNote.rich_content,/NoteIngredients/);
 const visible=await mcp("tools/call",{name:"list_notes",arguments:{}});
 assert.ok(JSON.parse(visible.payload.result.content[0].text).notes.some((n:{id:string;rich_content:string})=>n.id===sharedNote.id&&n.rich_content===sharedNote.rich_content));
 assert.ok((await bobActor.request("/api/notes")).data.notes.some((n:{id:string})=>n.id===sharedNote.id));
 const bob=(await db.byUsername("bob"))!;
 const privateList=(await db.lists(bob.id)).find(list=>list.owner_id===bob.id)!;
 const unrelated=await mcp("tools/call",{name:"get_list",arguments:{list_id:privateList.id}});
 assert.equal(unrelated.payload.result.isError,true);
 const readonlyConsent=await formRequest("approve","lists:read");
 const readonlyCode=new URL(readonlyConsent.headers.get("Location")!).searchParams.get("code")!;
 const readonlyGrant=await exchange(verifier,readonlyCode);
 assert.equal(readonlyGrant.status,200);
 const blockedWrite=await mcp("tools/call",{name:"add_items",arguments:{list_id:listId,items:[{title:"Forbidden"}]}},readonlyGrant.body.access_token);
 assert.equal(blockedWrite.payload.result.isError,true);
 const blockedRich=await mcp("tools/call",{name:"create_shared_rich_note",arguments:{partner_id:expectedBobId,note:{title:"Nope",rich:[{type:"heading",text:"No"}]}}},readonlyGrant.body.access_token);
 assert.equal(blockedRich.payload.result.isError,true);
 const refreshed=await app(new Request(base+"/oauth/token",{
  method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({grant_type:"refresh_token",client_id:clientId,refresh_token:granted.body.refresh_token,resource:base+"/mcp"})
 }));
 assert.equal(refreshed.status,200);
 const rotated=await refreshed.json() as Record<string,string>;
 assert.notEqual(rotated.access_token,granted.body.access_token);
 assert.equal((await mcp("tools/list",{})).status,401);
 assert.equal((await mcp("tools/list",{},rotated.access_token)).status,200);
 const replay=await app(new Request(base+"/oauth/token",{
  method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({grant_type:"refresh_token",client_id:clientId,refresh_token:granted.body.refresh_token,resource:base+"/mcp"})
 }));
 assert.equal(replay.status,400);
 assert.equal((await mcp("tools/list",{},rotated.access_token)).status,401);
});


test("concurrent ownership transfers and leaving preserve one owner",async()=>{
 const {runPromise}=await import("effect/Effect");
 const {ZachciankaService,listInput}=await import("./services.js");
 const service=new ZachciankaService(db);
 const alice=(await db.byUsername("alice"))!,bob=(await db.byUsername("bob"))!;
 const third=new Actor("charlie");
 assert.equal((await third.register()).status,201);
 const charlie=(await db.byUsername("charlie"))!;
 const createShared=async()=>{
  const list=await runPromise(service.createList(alice,listInput.parse({name:"Ownership race"})));
  for(const member of [bob,charlie])await db.run("INSERT INTO list_members(list_id,user_id,role,joined_at) VALUES(?,?,'editor',?)",list.id,member.id,new Date().toISOString());
  return list;
 };
 const list=await createShared();
 const transfers=await Promise.allSettled([
  runPromise(service.transferList(alice,list.id,bob.id)),
  runPromise(service.transferList(alice,list.id,charlie.id))
 ]);
 assert.equal(transfers.filter(result=>result.status==="fulfilled").length,1);
 const stored=(await db.get<{owner_id:string}>("SELECT owner_id FROM lists WHERE id=?",list.id))!;
 const owners=(await db.members(list.id)).filter(member=>member.role==="owner");
 assert.equal(owners.length,1);
 assert.equal(owners[0]!.user_id,stored.owner_id);
 const another=await createShared();
 await Promise.allSettled([
  runPromise(service.transferList(alice,another.id,bob.id)),
  runPromise(service.leaveList(bob,another.id))
 ]);
 const owner=(await db.get<{owner_id:string}>("SELECT owner_id FROM lists WHERE id=?",another.id))!;
 const finalOwners=(await db.members(another.id)).filter(member=>member.role==="owner");
 assert.equal(finalOwners.length,1);
 assert.equal(finalOwners[0]!.user_id,owner.owner_id);
});

test("profile counts retained own wishes with half-open month boundaries and preserves completion dates",async()=>{
 const owner=new Actor("profile_owner"),other=new Actor("profile_other");
 assert.equal((await owner.register()).status,201);
 assert.equal((await other.register()).status,201);
 const window="?from=2026-09-30T22%3A00%3A00.000Z&until=2026-10-31T23%3A00%3A00.000Z";
 assert.equal((await new Actor("profile_anon").request("/api/profile"+window)).status,401);
 const own=(await owner.request("/api/dashboard")).data.lists[0];
 const otherList=(await other.request("/api/dashboard")).data.lists[0];
 const shopping=(await owner.post("/api/lists",{name:"Not wishes",kind:"shopping"})).data.list;
 const archived=(await owner.post("/api/lists",{name:"Old wishes",kind:"wishes"})).data.list;
 const first=(await owner.post(`/api/lists/${own.id}/items`,{title:"At start"})).data.item;
 const end=(await owner.post(`/api/lists/${own.id}/items`,{title:"At end"})).data.item;
 const old=(await owner.post(`/api/lists/${archived.id}/items`,{title:"Archived"})).data.item;
 await owner.post(`/api/lists/${shopping.id}/items`,{title:"Shopping"});
 await other.post(`/api/lists/${otherList.id}/items`,{title:"Shared only"});
 await other.post(`/api/lists/${otherList.id}/invite`,{username:owner.username,role:"editor"});
 const invitation=(await owner.request("/api/dashboard")).data.invitations.find((entry:{list_id:string})=>entry.list_id===otherList.id);
 await owner.post(`/api/invitations/${invitation.id}/accept`);
 await db.run("UPDATE items SET created_at=? WHERE id=?","2026-09-30T22:00:00.000Z",first.id);
 await db.run("UPDATE items SET created_at=? WHERE id=?","2026-10-31T23:00:00.000Z",end.id);
 await db.run("UPDATE items SET created_at=? WHERE id=?","2026-09-30T21:59:59.999Z",old.id);
 const completed=(await owner.patch(`/api/items/${first.id}`,{completed:true})).data.item.completed_at;
 await owner.patch(`/api/items/${first.id}`,{title:"Title edited"});
 assert.equal((await db.get<{completed_at:string}>("SELECT completed_at FROM items WHERE id=?",first.id))?.completed_at,completed);
 await owner.patch(`/api/lists/${archived.id}`,{archived:true});
 const stats=(await owner.request("/api/profile"+window)).data;
 const ownerUser=await db.byUsername(owner.username);
 assert.deepEqual(stats,{registeredAt:ownerUser?.created_at,total:3,addedThisMonth:1,completed:1,pending:2});
 for(const query of ["?from=bad&until=bad","?from=2026-10-01T00:00:00Z&until=2026-10-01T00:00:00Z","?from=2026-10-01T00:00:00Z&until=2026-12-01T00:00:00Z",window+"&userId="+otherList.owner_id]){
  assert.equal((await owner.request("/api/profile"+query)).status,400);
 }
 await owner.patch(`/api/items/${first.id}`,{completed:false});
 assert.equal((await owner.request("/api/profile"+window)).data.pending,3);
});

test("private wish images enforce membership, CSRF, canonical format, concurrent caps and cascade cleanup",async()=>{
 const owner=new Actor("imageowner"),viewer=new Actor("imageviewer"),stranger=new Actor("imagestranger");
 await owner.register();await viewer.register();await stranger.register();
 const list=(await owner.request("/api/dashboard")).data.lists[0];
 const item=(await owner.post(`/api/lists/${list.id}/items`,{title:"Photo wish"})).data.item;
 await owner.post(`/api/lists/${list.id}/invite`,{username:viewer.username,role:"viewer"});
 const invitation=(await viewer.request("/api/dashboard")).data.invitations[0];
 await viewer.post(`/api/invitations/${invitation.id}/accept`);
 async function upload(actor:Actor,bytes:Uint8Array=jpeg,type="image/jpeg",id:string=crypto.randomUUID(),origin=base){
  return app(new Request(`${base}/api/items/${item.id}/attachments`,{method:"POST",headers:{Cookie:actor.cookie,Origin:origin,"Content-Type":type,"X-Attachment-Id":id},body:new Uint8Array(bytes)}));
 }
 assert.equal((await upload(new Actor("anon"))).status,401);
 assert.equal((await upload(stranger)).status,404);
 assert.equal((await upload(viewer)).status,403);
 assert.equal((await upload(owner,jpeg,"image/jpeg",crypto.randomUUID(),"https://evil.example")).status,403);
 assert.equal((await upload(owner,new Uint8Array([1,2,3]))).status,400);
 assert.equal((await upload(owner,jpeg,"image/png")).status,415);
 assert.equal((await upload(owner,new Uint8Array(307201))).status,413);
 const large=nearCapJpeg(),response=await upload(owner,large),{attachment}=await response.json() as {attachment:{id:string}};
 assert.equal(response.status,201);
 const download=await app(new Request(`${base}/api/attachments/${attachment.id}`,{headers:{Cookie:viewer.cookie}}));
 assert.equal(download.status,200);assert.equal(download.headers.get("cache-control"),"private, no-store");assert.equal(download.headers.get("x-content-type-options"),"nosniff");
 assert.deepEqual(new Uint8Array(await download.arrayBuffer()),large);
 assert.equal((await app(new Request(`${base}/api/attachments/${attachment.id}`))).status,401);
 assert.equal((await stranger.request(`/api/attachments/${attachment.id}`)).status,404);
 assert.equal((await viewer.request(`/api/attachments/${attachment.id}`,"DELETE")).status,403);
 const detail=(await owner.request(`/api/lists/${list.id}`)).data;
 assert.equal(detail.attachments.length,1);assert.equal(detail.attachments[0].byte_size,307200);
 assert.ok(!Object.hasOwn(detail.attachments[0],"bytes"));
 assert.equal((await upload(owner,large,"image/jpeg",attachment.id)).status,201);
 const concurrent=await Promise.all(Array.from({length:5},()=>upload(owner,webp,"image/webp")));
 assert.equal(concurrent.filter(result=>result.status===201).length,2);
 assert.equal(concurrent.filter(result=>result.status===409).length,3);
 assert.equal((await db.get<{count:number}>("SELECT count(*) AS count FROM attachments WHERE item_id=?",item.id))?.count,3);
 await owner.patch(`/api/lists/${list.id}`,{archived:true});
 assert.equal((await upload(owner)).status,403);
 assert.equal((await owner.request(`/api/attachments/${attachment.id}`,"DELETE")).status,403);
 await owner.patch(`/api/lists/${list.id}`,{archived:false});
 const sharedUser=(await db.byUsername(viewer.username))!;
 await owner.post(`/api/lists/${list.id}/members`,{userId:sharedUser.id});
 assert.equal((await viewer.request(`/api/attachments/${attachment.id}`)).status,404);
 assert.equal((await owner.request(`/api/attachments/${attachment.id}`,"DELETE")).status,200);
 await owner.request(`/api/items/${item.id}`,"DELETE");
 assert.equal((await db.get<{count:number}>("SELECT count(*) AS count FROM attachments WHERE item_id=?",item.id))?.count,0);
});

test("stream and image dimension validation reject absent-length oversized and malformed uploads",async()=>{
 const owner=new Actor("streamowner");await owner.register();
 const list=(await owner.request("/api/dashboard")).data.lists[0];
 const item=(await owner.post(`/api/lists/${list.id}/items`,{title:"Bounded image"})).data.item;
 const body=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new Uint8Array(200000));controller.enqueue(new Uint8Array(107201));controller.close();}});
 const streamed={method:"POST",headers:{Cookie:owner.cookie,Origin:base,"Content-Type":"image/jpeg","Content-Length":"1"},body,duplex:"half"} satisfies RequestInit & {duplex:"half"};
 const oversized=new Request(`${base}/api/items/${item.id}/attachments`,streamed);
 assert.equal((await app(oversized)).status,413);
 const dimensions=new Uint8Array(jpeg);const marker=dimensions.findIndex((value,index)=>value===255&&dimensions[index+1]===192);
 new DataView(dimensions.buffer).setUint16(marker+5,2049);
 const invalid=new Request(`${base}/api/items/${item.id}/attachments`,{method:"POST",headers:{Cookie:owner.cookie,Origin:base,"Content-Type":"image/jpeg"},body:dimensions});
 assert.equal((await app(invalid)).status,400);
 assert.equal((await db.get<{count:number}>("SELECT count(*) AS count FROM attachments WHERE item_id=?",item.id))?.count,0);
});

test("owner quota covers their lists and app quota remains atomic under parallel uploads",async()=>{
 const limits={...storageLimits};
 Object.assign(storageLimits,{ownerBytes:20*1024*1024,totalBytes:80*1024*1024});
 const owner=new Actor("quotaowner"),other=new Actor("quotaother");await owner.register();await other.register();
 const list=(await owner.request("/api/dashboard")).data.lists[0];
 const item=(await owner.post(`/api/lists/${list.id}/items`,{title:"Quota filler"})).data.item;
 const next=(await owner.post("/api/lists",{name:"Another wishlist",kind:"wishes"})).data.list;
 const target=(await owner.post(`/api/lists/${next.id}/items`,{title:"Across owner's lists"})).data.item;
 const seed=async(itemId:string,prefix:string,count:number)=>db.run(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<?)
  INSERT INTO attachments(id,item_id,content_type,byte_size,width,height,bytes,created_at) SELECT ?||x,?,'image/jpeg',307200,1,1,zeroblob(307200),'2026-01-01T00:00:00Z' FROM n`,count,prefix,itemId);
 async function upload(actor:Actor,itemId:string,bytes:Uint8Array){return app(new Request(`${base}/api/items/${itemId}/attachments`,{method:"POST",headers:{Cookie:actor.cookie,Origin:base,"Content-Type":"image/jpeg"},body:new Uint8Array(bytes)}));}
 await seed(item.id,"owner-quota-",67);
 const capResults=await Promise.all([upload(owner,target.id,nearCapJpeg()),upload(owner,target.id,nearCapJpeg())]);
 assert.equal(capResults.filter(response=>response.status===201).length,1);
 assert.equal(capResults.filter(response=>response.status===409).length,1);
 const otherList=(await other.request("/api/dashboard")).data.lists[0];
 const otherItem=(await other.post(`/api/lists/${otherList.id}/items`,{title:"App filler"})).data.item;
 await seed(otherItem.id,"transfer-quota-",67);
 await owner.post(`/api/lists/${list.id}/invite`,{username:other.username,role:"editor"});
 const transferInvitation=(await other.request("/api/dashboard")).data.invitations[0];await other.post(`/api/invitations/${transferInvitation.id}/accept`);
 const otherUser=(await db.byUsername(other.username))!;
 assert.equal((await owner.post(`/api/lists/${list.id}/transfer`,{userId:otherUser.id})).status,409);
 assert.equal((await db.get<{owner_id:string}>("SELECT owner_id FROM lists WHERE id=?",list.id))?.owner_id,list.owner_id);
 await db.run("DELETE FROM attachments WHERE item_id=?",otherItem.id);
 await seed(otherItem.id,"app-quota-",272);
 const room=await owner.request(`/api/items/${item.id}`,"DELETE");assert.equal(room.status,200);
 await owner.request(`/api/items/${target.id}`,"DELETE");
 const third=new Actor("quotaeligible");await third.register();const thirdList=(await third.request("/api/dashboard")).data.lists[0];
 const thirdItem=(await third.post(`/api/lists/${thirdList.id}/items`,{title:"App limit"})).data.item;
 const results=await Promise.all([upload(third,thirdItem.id,nearCapJpeg()),upload(third,thirdItem.id,nearCapJpeg())]);
 assert.equal(results.filter(response=>response.status===201).length,1);
 assert.equal(results.filter(response=>response.status===409).length,1);
 await other.request(`/api/items/${otherItem.id}`,"DELETE");
 assert.equal((await upload(third,thirdItem.id,jpeg)).status,201);
 await third.patch(`/api/lists/${thirdList.id}`,{archived:true});await third.request(`/api/lists/${thirdList.id}`,"DELETE");
 assert.equal((await db.get<{count:number}>("SELECT count(*) AS count FROM attachments WHERE item_id=?",thirdItem.id))?.count,0);
 Object.assign(storageLimits,limits);
});


test("D1 enforces three pending pins atomically, releases slots and isolates personal sort preferences",async()=>{
 const owner=new Actor("pinsowner"),editor=new Actor("pinseditor"),viewer=new Actor("pinsviewer");
 assert.equal((await owner.register("Pin Owner")).status,201);
 assert.equal((await editor.register("Pin Editor")).status,201);
 assert.equal((await viewer.register("Pin Viewer")).status,201);
 const list=(await owner.request("/api/dashboard")).data.lists[0];
 const listId=list.id as string;
 const wishes:{id:string}[]=[];
 for(let n=0;n<6;n++){
  const response=await owner.post(`/api/lists/${listId}/items`,{title:"Wish "+n,priority:n%3+1});
  assert.equal(response.status,201);
  wishes.push(response.data.item);
 }
 async function invite(member:Actor,role:"editor"|"viewer"){
  assert.equal((await owner.post(`/api/lists/${listId}/invite`,{username:member.username,role})).status,201);
  const invite=(await member.request("/api/dashboard")).data.invitations.find((v:{list_name:string})=>v.list_name===list.name);
  assert.ok(invite);
  assert.equal((await member.post(`/api/invitations/${invite.id}/accept`)).status,200);
 }
 await invite(editor,"editor");
 await invite(viewer,"viewer");
 assert.equal((await viewer.patch(`/api/items/${wishes[0]!.id}/pin`,{pinned:true})).status,403);
 assert.equal((await viewer.patch(`/api/lists/${listId}/sort`,{filter:"pending",mode:"priority"})).status,200);
 assert.equal((await viewer.request(`/api/lists/${listId}`)).data.sortPreferences.pending,"priority");
 assert.equal((await owner.request(`/api/lists/${listId}`)).data.sortPreferences.pending,"newest");
 assert.equal((await editor.patch(`/api/lists/${listId}/sort`,{filter:"fulfilled",mode:"alphabetical"})).status,200);
 assert.deepEqual((await editor.request(`/api/lists/${listId}`)).data.sortPreferences,{pending:"newest",fulfilled:"alphabetical"});
 assert.equal((await owner.patch(`/api/lists/${listId}/sort`,{filter:"pending",mode:"due"})).status,200);
 assert.equal((await owner.patch(`/api/lists/${listId}/sort`,{filter:"fulfilled",mode:"oldest"})).status,200);
 assert.deepEqual((await owner.request(`/api/lists/${listId}`)).data.sortPreferences,{pending:"due",fulfilled:"oldest"});
 for(const invalid of [{filter:"pending",mode:"random"},{filter:"oops",mode:"newest"},{filter:"pending",mode:"newest",extra:1}]){
  assert.equal((await owner.patch(`/api/lists/${listId}/sort`,invalid)).status,400);
 }
 const unauthorized=new Actor("pinsstranger");
 assert.equal((await unauthorized.patch(`/api/lists/${listId}/sort`,{filter:"pending",mode:"oldest"})).status,401);
 const personalList=(await viewer.request("/api/dashboard")).data.lists.find((l:{owner_id:string})=>l.owner_id!==(list.owner_id as string));
 assert.ok(personalList);
 assert.equal((await viewer.patch(`/api/items/${wishes[0]!.id}/pin`,{pinned:false})).status,403);
 assert.equal((await owner.patch(`/api/items/${wishes[0]!.id}/pin`,{pinned:true})).status,200);
 assert.equal((await editor.patch(`/api/items/${wishes[1]!.id}/pin`,{pinned:true})).status,200);
 assert.equal((await owner.patch(`/api/items/${wishes[2]!.id}/pin`,{pinned:true})).status,200);
 const initial=(await viewer.request(`/api/lists/${listId}`)).data.items;
 assert.equal(initial.filter((item:{pinned_at:string|null})=>item.pinned_at).length,3);
 assert.equal((await owner.patch(`/api/items/${wishes[3]!.id}/pin`,{pinned:true})).status,409);
 assert.equal((await owner.patch(`/api/items/${wishes[3]!.id}/pin`,{pinned:true})).data.error,"pin_limit");
 assert.equal((await owner.patch(`/api/items/${wishes[0]!.id}/pin`,{pinned:true})).status,200,"repinning is idempotent");
 assert.equal((await owner.patch(`/api/items/${wishes[0]!.id}/pin`,{pinned:false})).status,200);
 assert.equal((await owner.patch(`/api/items/${wishes[1]!.id}/pin`,{pinned:false})).status,200);
 // Contending pin attempts race for two free slots. Exactly two may succeed.
 const contenders=await Promise.all([owner,editor,owner].map((actor,index)=>actor.patch(`/api/items/${wishes[index+3]!.id}/pin`,{pinned:true})));
 assert.deepEqual(contenders.map(c=>c.status).sort(),[200,200,409]);
 assert.equal((await owner.request(`/api/lists/${listId}`)).data.items.filter((item:{pinned_at:string|null})=>item.pinned_at).length,3);
 const pinned=(await owner.request(`/api/lists/${listId}`)).data.items.find((item:{pinned_at:string|null})=>item.pinned_at);
 assert.ok(pinned);
 assert.equal((await editor.patch(`/api/items/${pinned.id}`,{completed:true})).status,200);
 let updated=(await owner.request(`/api/lists/${listId}`)).data.items.find((item:{id:string})=>item.id===pinned.id);
 assert.equal(updated.pinned_at,null);
 assert.ok(updated.completed_at);
 assert.equal((await owner.patch(`/api/items/${pinned.id}/pin`,{pinned:true})).status,409);
 assert.equal((await owner.patch(`/api/items/${pinned.id}`,{completed:false})).status,200);
 updated=(await owner.request(`/api/lists/${listId}`)).data.items.find((item:{id:string})=>item.id===pinned.id);
 assert.equal(updated.pinned_at,null,"undo does not restore a former pin");
 const nextUnpinned=(await owner.request(`/api/lists/${listId}`)).data.items.find((item:{pinned_at:string|null,completed_at:string|null})=>!item.pinned_at&&!item.completed_at);
 assert.ok(nextUnpinned);
 assert.equal((await owner.patch(`/api/items/${nextUnpinned.id}/pin`,{pinned:true})).status,200,"completion freed a slot");
 const grocery=(await owner.post("/api/lists",{name:"Groceries pinned?",kind:"shopping",emoji:"🛒"})).data.list;
 const groceryItem=(await owner.post(`/api/lists/${grocery.id}/items`,{title:"Bread"})).data.item;
 assert.equal((await owner.patch(`/api/items/${groceryItem.id}/pin`,{pinned:true})).status,403);
 assert.equal((await owner.patch(`/api/lists/${grocery.id}/sort`,{filter:"pending",mode:"newest"})).status,403);
 assert.equal((await owner.patch(`/api/lists/${listId}`,{archived:true})).status,200);
 assert.equal((await owner.patch(`/api/items/${wishes[0]!.id}/pin`,{pinned:true})).status,403);
 assert.equal((await viewer.patch(`/api/lists/${listId}/sort`,{filter:"pending",mode:"alphabetical"})).status,403);
});

test("public instance guards: parallel guesses, stale invitations, sign out everywhere and account deletion",async()=>{
 const owner=new Actor("guardowner"),heir=new Actor("guardheir"),stranger=new Actor("guardstranger");
 for(const actor of [owner,heir,stranger])assert.equal((await actor.register()).status,201);
 const guesses=await Promise.all(Array.from({length:25},()=>new Actor("guardowner").request("/api/auth/login","POST",
  {username:"guardowner",password:"WrongPassword2026!"},{"cf-connecting-ip":"198.18.9.9"})));
 assert.equal(guesses.filter(guess=>guess.status===401).length,10);
 assert.equal(guesses.filter(guess=>guess.status===429).length,15);

 const {list}=(await owner.post("/api/lists",{name:"Handover",kind:"shopping"})).data;
 await owner.post(`/api/lists/${list.id}/invite`,{username:heir.username});
 await heir.post(`/api/invitations/${(await heir.request("/api/dashboard")).data.invitations[0].id}/accept`);
 await owner.post(`/api/lists/${list.id}/invite`,{username:stranger.username,role:"editor"});
 const heirId=(await db.byUsername(heir.username))!.id;
 assert.equal((await owner.post(`/api/lists/${list.id}/transfer`,{userId:heirId})).status,200);
 const stale=(await stranger.request("/api/dashboard")).data.invitations[0];
 assert.equal((await stranger.post(`/api/invitations/${stale.id}/accept`)).status,409);
 for(let attempt=0;attempt<2;attempt++)await heir.post(`/api/lists/${list.id}/invite`,{username:stranger.username});
 assert.equal((await heir.post(`/api/lists/${list.id}/invite`,{username:stranger.username})).status,201);
 assert.equal((await heir.post(`/api/lists/${list.id}/invite`,{username:stranger.username})).status,429);

 const ownerId=(await db.byUsername(owner.username))!.id,second=new Actor(owner.username);
 await second.request("/api/auth/login","POST",{username:owner.username,password,remember:true},{"cf-connecting-ip":"198.18.9.10"});
 await db.run("INSERT INTO oauth_clients(id,client_name,redirect_uris,created_at) VALUES('guard-client','Guard','[]',?)",new Date().toISOString());
 await db.run(`INSERT INTO oauth_tokens(access_hash,refresh_hash,client_id,user_id,scope,resource,expires_at,refresh_expires_at,created_at)
  VALUES('guard-access','guard-refresh','guard-client',?,'lists:read','x','9999','9999','now')`,ownerId);
 assert.equal((await owner.post("/api/account/sign-out-everywhere")).status,200);
 assert.equal((await second.request("/api/auth/me")).status,401);
 assert.ok((await db.get<{revoked_at:string}>("SELECT revoked_at FROM oauth_tokens WHERE access_hash='guard-access'"))?.revoked_at);

 await stranger.post("/api/lists",{name:"Mine"});
 assert.equal((await stranger.post("/api/account/delete",{password:"WrongPassword2026!"})).status,403);
 assert.equal((await stranger.post("/api/account/delete",{password})).status,200);
 assert.equal((await stranger.request("/api/auth/me")).status,401);
 assert.equal(await db.byUsername(stranger.username),undefined);
 assert.equal((await new Actor(stranger.username).register()).status,201);
});

test("account controls: password change, connected apps and cancelled invitations",async()=>{
 const owner=new Actor("controlowner"),guest=new Actor("controlguest");
 for(const actor of [owner,guest])assert.equal((await actor.register()).status,201);
 const ownerId=(await db.byUsername(owner.username))!.id,other=new Actor(owner.username);
 await other.request("/api/auth/login","POST",{username:owner.username,password,remember:true},{"cf-connecting-ip":"198.18.9.20"});
 const next="Another-Password-2026";
 assert.equal((await owner.post("/api/account/password",{current:"WrongPassword2026!",next})).status,403);
 assert.equal((await owner.post("/api/account/password",{current:password,next})).status,200);
 assert.equal((await owner.request("/api/auth/me")).status,200);
 assert.equal((await other.request("/api/auth/me")).status,401);
 assert.equal((await other.request("/api/auth/login","POST",{username:owner.username,password:next,remember:true},{"cf-connecting-ip":"198.18.9.21"})).status,200);

 await db.run("INSERT INTO oauth_clients(id,client_name,redirect_uris,created_at) VALUES('control-client','ChatGPT','[\"https://chatgpt.com/cb\"]',?)",new Date().toISOString());
 await db.run(`INSERT INTO oauth_tokens(access_hash,refresh_hash,client_id,user_id,scope,resource,expires_at,refresh_expires_at,created_at)
  VALUES('control-access','control-refresh','control-client',?,'lists:read','x','9999','9999','2026-01-01T00:00:00Z')`,ownerId);
 assert.deepEqual((await owner.request("/api/account/apps")).data.apps,[{id:"control-client",name:"ChatGPT",host:"chatgpt.com",verified:true,connectedAt:"2026-01-01T00:00:00Z"}]);
 assert.deepEqual((await guest.request("/api/account/apps")).data.apps,[]);
 await guest.request("/api/account/apps/control-client","DELETE");
 assert.equal((await owner.request("/api/account/apps")).data.apps.length,1);
 assert.equal((await owner.request("/api/account/apps/control-client","DELETE")).status,200);
 assert.deepEqual((await owner.request("/api/account/apps")).data.apps,[]);

 const {list}=(await owner.post("/api/lists",{name:"Weekend",kind:"shopping"})).data;
 await owner.post(`/api/lists/${list.id}/invite`,{username:guest.username});
 const [pending]=(await owner.request(`/api/lists/${list.id}`)).data.pendingInvites;
 assert.equal(pending.username,guest.username);
 assert.equal((await guest.request(`/api/invitations/${pending.id}`,"DELETE")).status,404);
 assert.equal((await owner.request(`/api/invitations/${pending.id}`,"DELETE")).status,200);
 assert.deepEqual((await owner.request(`/api/lists/${list.id}`)).data.pendingInvites,[]);
 assert.equal((await guest.post(`/api/invitations/${pending.id}/accept`)).status,404);
 assert.equal((await owner.post(`/api/lists/${list.id}/invite`,{username:guest.username})).status,201);
 assert.equal((await guest.post(`/api/invitations/${pending.id}/accept`)).status,200);
});
