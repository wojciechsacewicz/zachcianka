import { Store, now, type User } from "./storage.js";

export class AppError extends Error {
 constructor(readonly status:number,message:string,readonly code="request_failed"){super(message);this.name="AppError";}
}

const SESSION_DAYS=400;
const SESSION_MILLISECONDS=SESSION_DAYS*86_400_000;
const BROWSER_SESSION_MILLISECONDS=86_400_000;
const sessionLifetime=(persistent:boolean)=>persistent?SESSION_MILLISECONDS:BROWSER_SESSION_MILLISECONDS;
const PASSWORD_ITERATIONS=100_000;
const PASSWORD_ROUNDS=6;
const encoder=new TextEncoder();

export function base64Url(bytes:Uint8Array){
 let value="";
 for (const part of bytes) value+=String.fromCharCode(part);
 return btoa(value).replace(/\+/g,"-").replace(/\//g,"_").replace(/=/g,"");
}
export function decodeBase64(value:string){
 const decoded=atob(value.replace(/-/g,"+").replace(/_/g,"/"));
 return Uint8Array.from(decoded,char=>char.charCodeAt(0));
}
export function token(){
 return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}
export async function hash(value:string){
 const data=await crypto.subtle.digest("SHA-256",encoder.encode(value));
 return Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,"0")).join("");
}
async function derivePassword(input:Uint8Array,salt:Uint8Array,iterations:number){
 const key=await crypto.subtle.importKey("raw",input as BufferSource,"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:salt as BufferSource,iterations},key,256);
 return new Uint8Array(bits);
}
async function deriveChainedPassword(password:string,salt:Uint8Array){
 let input=encoder.encode(password);
 for(let round=0;round<PASSWORD_ROUNDS;round++){
  // Domain-separated salts keep sequential stages distinct under Workers' per-call ceiling.
  const roundSalt=new Uint8Array(salt.length+1);
  roundSalt.set(salt);
  roundSalt[salt.length]=round;
  input=await derivePassword(input,roundSalt,PASSWORD_ITERATIONS);
 }
 return input;
}
export async function passwordHash(password:string):Promise<string>{
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const derived=await deriveChainedPassword(password,salt);
 return `pbkdf2-sha256-chain-v2$${PASSWORD_ITERATIONS}$${PASSWORD_ROUNDS}$${base64Url(salt)}$${base64Url(derived)}`;
}
let missingUserHash:Promise<string>|undefined;
export async function passwordCheckOrDelay(password:string,encoded:string|undefined){
 if(encoded)return passwordCheck(password,encoded);
 missingUserHash??=passwordHash("zachcianka-missing-user");
 await passwordCheck(password,await missingUserHash);
 return false;
}
export async function passwordCheck(password:string,encoded:string){
 const parts=encoded.split("$");
 const chained=parts[0]==="pbkdf2-sha256-chain-v2";
 if(chained?parts.length!==5:parts.length!==4||parts[0]!=="pbkdf2-sha256-v1")return false;
 const iterations=Number(parts[1]);
 if(chained){
  if(iterations!==PASSWORD_ITERATIONS||parts[2]!==String(PASSWORD_ROUNDS))return false;
 }else if(!Number.isInteger(iterations)||iterations<100_000||iterations>1_000_000)return false;
 let actual:Uint8Array,salt:Uint8Array;
 try{salt=decodeBase64(parts[chained?3:2]!);actual=decodeBase64(parts[chained?4:3]!);}catch{return false;}
 if(salt.length!==16||actual.length!==32)return false;
 const expected=chained?await deriveChainedPassword(password,salt):await derivePassword(encoder.encode(password),salt,iterations);
 // Avoid timing-dependent early return.
 let mismatch=0;
 for(let index=0;index<actual.length;index++)mismatch|=actual[index]!^expected[index]!;
 return mismatch===0;
}
function cookieName(request:Request){
 return new URL(request.url).protocol==="https:"?"__Host-zc_session":"zc_session";
}
function sessionCookie(request:Request,value:string,persistent:boolean){
 const attrs=[`${cookieName(request)}=${value}`,"Path=/","HttpOnly","SameSite=Lax"];
 if(new URL(request.url).protocol==="https:")attrs.push("Secure");
 if(persistent)attrs.push(`Max-Age=${SESSION_DAYS*86_400}`);
 return attrs.join("; ");
}
function cookie(request:Request,key:string){
 return request.headers.get("Cookie")?.split(";").map(v=>v.trim()).find(v=>v.startsWith(key+"="))?.slice(key.length+1);
}
export async function sessionHash(request:Request){
 const value=cookie(request,cookieName(request));
 return value?hash(value):"";
}
export async function sessionUser(store:Store,request:Request,responseHeaders?:Headers):Promise<User|undefined>{
 const value=cookie(request,cookieName(request));
 if(!value)return undefined;
 const row=await store.get<{user_id:string;expires_at:string;persistent:number}>("SELECT user_id,expires_at,persistent FROM sessions WHERE token_hash=?",await hash(value));
 if(!row||row.expires_at<now())return undefined;
 const persistent=row.persistent===1,lifetime=sessionLifetime(persistent);
 if(responseHeaders && Date.parse(row.expires_at)-Date.now()<lifetime/4){
  await store.run("UPDATE sessions SET expires_at=?,last_seen_at=? WHERE token_hash=?",
   new Date(Date.now()+lifetime).toISOString(),now(),await hash(value));
  responseHeaders.append("Set-Cookie",sessionCookie(request,value,persistent));
 }
 return store.user(row.user_id);
}
export async function requireUser(store:Store,request:Request,responseHeaders?:Headers){
 const user=await sessionUser(store,request,responseHeaders);
 if(!user)throw new AppError(401,"Sign in to continue.","unauthenticated");
 return user;
}
export async function createSession(store:Store,request:Request,headers:Headers,userId:string,remember:boolean){
 const value=token(),ts=now();
 // Old expired leases can be cleaned opportunistically; no stateful server required.
 await store.run("DELETE FROM sessions WHERE expires_at<?",ts);
 await store.run("INSERT INTO sessions(token_hash,user_id,expires_at,created_at,last_seen_at,persistent) VALUES(?,?,?,?,?,?)",
  await hash(value),userId,new Date(Date.now()+sessionLifetime(remember)).toISOString(),ts,ts,remember?1:0);
 headers.append("Set-Cookie",sessionCookie(request,value,remember));
}
export async function destroySession(store:Store,request:Request,headers:Headers){
 const value=cookie(request,cookieName(request));
 if(value)await store.run("DELETE FROM sessions WHERE token_hash=?",await hash(value));
 headers.append("Set-Cookie",sessionCookie(request,"",false)+"; Max-Age=0");
}
export function assertSameOrigin(request:Request){
 const origin=request.headers.get("Origin");
 const expected=new URL(request.url).origin;
 if(!origin || origin!==expected || request.headers.get("sec-fetch-site")==="cross-site")
  throw new AppError(403,"Cross-site request rejected.","csrf");
}
export function publicIp(request:Request){
 const ip=request.headers.get("CF-Connecting-IP")??"unknown";
 return ip.includes(":")?ip.split(":").slice(0,4).join(":")+"::/64":ip;
}
export function userPayload(user:User){
 return {id:user.id,username:user.username,displayName:user.display_name,avatar:user.avatar,bio:user.bio,theme:user.theme,locale:user.locale,accent:user.accent,notifyNewWishes:user.notify_new_wishes===1};
}
const RATE_LIMIT_RETENTION_MILLISECONDS=2*86_400_000;
export type Limit={key:string;max:number;windowMs:number};
export const minutes=(value:number)=>value*60_000;
export async function consumeLimits(store:Store,limits:Limit[],message="Too many attempts. Try again later."){
 const ts=now();
 await store.run("DELETE FROM login_attempts WHERE occurred_at<?",new Date(Date.now()-RATE_LIMIT_RETENTION_MILLISECONDS).toISOString());
 for(const {key,max,windowMs} of limits){
  const result=await store.run(`INSERT INTO login_attempts(key,occurred_at) SELECT ?,?
    WHERE (SELECT count(*) FROM login_attempts WHERE key=? AND occurred_at>?)<?`,
   key,ts,key,new Date(Date.now()-windowMs).toISOString(),max);
  if(result.meta.changes!==1)throw new AppError(429,message,"rate_limited");
 }
}
export async function clearAttempts(store:Store,key:string){await store.run("DELETE FROM login_attempts WHERE key=?",key);}
