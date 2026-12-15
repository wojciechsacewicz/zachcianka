import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import type { Miniflare } from "miniflare";
import { createTestMiniflare } from "./test-support/miniflare.js";
import type { D1Database } from "@cloudflare/workers-types";
import { createApp } from "./app.js";

const origin="http://localhost:3000";
let mf:Miniflare,app:ReturnType<typeof createApp>;
before(async()=>{
 mf=createTestMiniflare("social-tests", ["nodejs_compat"]);
 const db=await mf.getD1Database("DB");
 const migrations=new URL("../migrations/",import.meta.url);
 for(const name of readdirSync(migrations).filter(name=>name.endsWith(".sql")).sort()){
  const source=readFileSync(new URL(name,migrations),"utf8");
  for(const sql of source.split(";").map(value=>value.trim()).filter(Boolean))await db.prepare(sql).run();
 }
 app=createApp({DB:db as unknown as D1Database});
});
after(async()=>{await mf.dispose();});

let ip=0;
async function actor(username:string){
 let cookie="";
 const address="198.18.6."+(++ip);
 async function request(path:string,method="GET",body?:unknown,status=200){
  const res=await app(new Request(origin+"/api/"+path,{method,headers:{
   Origin:origin,Cookie:cookie,"Content-Type":"application/json","cf-connecting-ip":address
  },body:JSON.stringify(body)}));
  const session=res.headers.get("set-cookie");
  if(session)cookie=session.split(";")[0]!;
  const data=await res.json() as Record<string,any>;
  assert.equal(res.status,status,method+" "+path+" "+JSON.stringify(data));
  return data;
 }
 const {user}=await request("auth/register","POST",{username,password:"TestAccount2026!",displayName:username},201);
 return {id:user.id,request,post:(path:string,body:unknown,status=201)=>request(path,"POST",body,status),
  person:{id:user.id,username,display_name:username}};
}

test("only the recipient can accept a unique request, either side can revoke it",async()=>{
 const a=await actor("alice"),b=await actor("bob"),c=await actor("eve");
 await a.post("friends",{username:"Alice"},400);
 await a.post("friends",{username:"nobody"},404);
 await a.post("friends",{username:"BOB"});
 await b.post("friends",{username:"alice"},409);
 await a.post("friends/"+b.id+"/accept",{},404);
 await c.post("friends/"+a.id+"/accept",{},404);
 assert.deepEqual((await a.request("people")).outgoing,[b.person]);
 assert.deepEqual((await b.request("people")).incoming,[a.person]);
 assert.equal((await b.request("home")).friendRequests,1);
 assert.deepEqual((await b.request("people")).people,[]);
 await b.post("friends/"+a.id+"/accept",{},200);
 assert.equal((await b.request("home")).friendRequests,0);
 for(const [self,peer] of [[a,b],[b,a]] as const){
  const data=await self.request("people");
  assert.deepEqual(data.people,[{...peer.person,avatar:null}]);
  assert.deepEqual(data.friends,[{...peer.person,avatar:null}]);
 }
 await c.request("friends/"+a.id,"DELETE",undefined,404);
 await a.request("friends/"+b.id,"DELETE");
 assert.deepEqual((await b.request("people")).people,[]);
 await a.post("friends",{username:"bob"});
 await b.request("friends/"+a.id,"DELETE");
 await a.post("friends",{username:"bob"});
 await a.request("friends/"+b.id,"DELETE");
 assert.equal((await b.request("home")).friendRequests,0);
});

test("private group snapshots invite nonfriends, preserving memberships and pending roles",async()=>{
 const a=await actor("owner"),b=await actor("guest"),c=await actor("other");
 const input={name:"Family",emoji:"🏠",usernames:["GUEST","other"]};
 for(const usernames of [["guest","Guest"],["owner"],Array.from({length:21},(_,i)=>"guest"+i)]){
  await a.post("groups",{...input,usernames},400);
 }
 const {group}=await a.post("groups",input);
 const path="groups/"+group.id,shareGroup={id:group.id};
 assert.deepEqual(group.members,[b.person,c.person]);
 assert.deepEqual((await b.request("people")).groups,[]);
 await b.request(path,"PATCH",{...input,usernames:["owner"]},404);
 await b.request(path,"DELETE",undefined,404);
 await a.request(path,"PATCH",{...input,usernames:["missing"]},404);
 assert.deepEqual((await a.request("people")).groups,[group]);
 await b.post("lists",{name:"Private",shareGroup},404);
 assert.equal((await b.request("home")).lists.length,1);
 await a.post("lists",{name:"Conflict",shareGroup,shareWith:{username:"guest"}},400);
 const {list}=await a.post("lists",{name:"Gifts",kind:"wishes",shareGroup});
 const listPath="lists/"+list.id,invite=listPath+"/invite-group";
 const [invitation]=(await b.request("home")).invitations;
 assert.equal(invitation.can_complete,1);
 assert.deepEqual((await b.request("people")).people,[]);
 await b.post("invitations/"+invitation.id+"/accept",{},200);
 assert.deepEqual((await b.request("people")).people,[{...a.person,avatar:null}]);
 await b.post(invite,shareGroup,403);
 assert.deepEqual(await a.post(invite,{...shareGroup,role:"editor"}),{invited:0,skipped:2});
 const [pending]=(await c.request("home")).invitations;
 assert.equal(pending.can_complete,1);
 await c.post("invitations/"+pending.id+"/decline",{},200);
 assert.deepEqual(await a.post(invite,shareGroup),{invited:1,skipped:1});
 await a.request(listPath,"PATCH",{archived:true});
 assert.deepEqual((await b.request("people")).people,[]);
 await a.post(invite,shareGroup,403);
 await a.post(listPath+"/invite",{username:"other"},403);
 await c.post("invitations/"+pending.id+"/accept",{},409);
 const {list:shopping}=await a.post("lists",{name:"Shop",shareWith:{username:"guest"}});
 assert.equal((await b.request("home")).invitations[0].role,"editor");
 await a.request(path,"PATCH",{...input,usernames:["other"]});
 assert.equal((await c.request("home")).invitations.length,1);
 const shopInvite="lists/"+shopping.id+"/invite-group";
 await a.post(shopInvite,{...shareGroup,role:"completer"},400);
 assert.deepEqual(await a.post(shopInvite,shareGroup),{invited:1,skipped:0});
 assert.equal((await c.request("home")).invitations.find((i:{list_id:string})=>i.list_id===shopping.id).role,"editor");
 await a.request(path,"DELETE");
 await a.post(shopInvite,shareGroup,404);
 assert.equal((await c.request("home")).invitations.length,2);
});
