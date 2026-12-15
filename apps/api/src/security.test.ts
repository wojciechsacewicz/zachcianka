import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import { test } from "node:test";
import { base64Url, passwordCheck, passwordHash } from "./security.js";

test("password hashing respects the Workers PBKDF2 ceiling without reducing total work",async(context)=>{
 const original=crypto.subtle.deriveBits.bind(crypto.subtle);
 const calls:{iterations:number;salt:string}[]=[];
 context.mock.method(crypto.subtle,"deriveBits",async(...args:Parameters<SubtleCrypto["deriveBits"]>)=>{
  const algorithm=args[0];
  if(typeof algorithm!=="string" && algorithm.name==="PBKDF2" && "iterations" in algorithm && "salt" in algorithm){
   const spec=algorithm as Pbkdf2Params;
   assert.ok(spec.iterations<=100_000,"production Workers rejects larger single calls");
   calls.push({iterations:spec.iterations,salt:Buffer.from(spec.salt as Uint8Array).toString("hex")});
  }
  return original(...args);
 });
 const encoded=await passwordHash("ProductionPassword2026!");
 assert.match(encoded,/^pbkdf2-sha256-chain-v2\$100000\$6\$/);
 assert.equal(calls.length,6);
 assert.equal(calls.reduce((total,call)=>total+call.iterations,0),600_000);
 assert.equal(new Set(calls.map(call=>call.salt)).size,6);
 assert.equal(await passwordCheck("ProductionPassword2026!",encoded),true);
 assert.equal(await passwordCheck("WrongPassword2026!",encoded),false);
 assert.equal(await passwordCheck("ProductionPassword2026!",encoded.replace("$6$","$999999$")),false);
 assert.equal(await passwordCheck("ProductionPassword2026!",encoded.replace("$100000$","$600000$")),false);
 assert.equal(await passwordCheck("ProductionPassword2026!","invalid"),false);
});

test("legacy v1 hashes retain their original verification semantics",async()=>{
 const salt=new Uint8Array(16).fill(19);
 const expected=pbkdf2Sync("LegacyPassword2026!",salt,100_000,32,"sha256");
 const encoded=`pbkdf2-sha256-v1$100000$${base64Url(salt)}$${base64Url(expected)}`;
 assert.equal(await passwordCheck("LegacyPassword2026!",encoded),true);
 assert.equal(await passwordCheck("WrongPassword2026!",encoded),false);
});
