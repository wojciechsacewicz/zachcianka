import { z } from "zod";
import { Store, now, uuid, type OAuthClient, type OAuthGrant, type OAuthToken } from "./storage.js";
import { AppError, assertSameOrigin, base64Url, consumeLimits, hash, minutes, publicIp, requireUser, token } from "./security.js";
import { json, readBody, readJson, redirect } from "./http.js";

const scopes=["lists:read","lists:write","notifications:read","notifications:send","offline_access"];
const registration=z.object({
 client_name:z.string().trim().min(1).max(120).default("MCP client"),
 redirect_uris:z.array(z.string().max(2048)).min(1).max(8),
 token_endpoint_auth_method:z.literal("none").optional()
}).passthrough();
const trustedClients=[
 {name:/chat\s*gpt|open\s*ai/i,hosts:["chatgpt.com","chat.openai.com"]},
 {name:/claude|anthropic/i,hosts:["claude.ai","claude.com"]}
];
const loopbackHosts=["localhost","127.0.0.1","[::1]"];
const reservedName=/zachcianka|chat\s*gpt|open\s*ai|claude|anthropic/i;
export function redirectTrust(name:string,callback:string){
 const host=new URL(callback).hostname;
 const vendor=trustedClients.find(entry=>entry.hosts.includes(host));
 return {host,verified:!!vendor&&vendor.name.test(name),local:loopbackHosts.includes(host)};
}
function assertHonestName(name:string,urls:string[]){
 if(!reservedName.test(name))return;
 const vendor=trustedClients.find(entry=>entry.name.test(name));
 if(!vendor||!urls.every(url=>vendor.hosts.includes(new URL(url).hostname)))
  throw new AppError(400,"This client name is reserved for its official redirect addresses.","invalid_client_metadata");
}
export const oauthOrigin=(req:Request)=>new URL(req.url).origin;
export const oauthResource=(req:Request)=>new URL("/mcp",req.url).href;
function pkceChallenge(verifier:string){
 return hash(verifier).then(digest=>base64Url(Uint8Array.from(digest.match(/.{2}/g)!.map(part=>parseInt(part,16)))));
}
function secureEqual(a:string,b:string){
 if(a.length!==b.length)return false;
 let bits=0;
 for(let i=0;i<a.length;i++)bits|=a.charCodeAt(i)^b.charCodeAt(i);
 return bits===0;
}
function validRedirect(value:string){
 let parsed:URL;
 try{parsed=new URL(value);}catch{throw new AppError(400,"Invalid OAuth redirect URL.","invalid_redirect_uri");}
 if(parsed.hash||parsed.username||parsed.password||!["https:","http:"].includes(parsed.protocol))
  throw new AppError(400,"Invalid OAuth redirect.","invalid_redirect_uri");
 if(parsed.protocol==="http:"&&!["localhost","127.0.0.1","[::1]"].includes(parsed.hostname))
  throw new AppError(400,"Only loopback HTTP redirect URLs are permitted.","invalid_redirect_uri");
 return parsed.href;
}
export function oauthMetadata(req:Request){
 const base=oauthOrigin(req);
 return {issuer:base,authorization_endpoint:base+"/oauth/authorize",token_endpoint:base+"/oauth/token",
  registration_endpoint:base+"/oauth/register",revocation_endpoint:base+"/oauth/revoke",
  response_types_supported:["code"],grant_types_supported:["authorization_code","refresh_token"],
  token_endpoint_auth_methods_supported:["none"],code_challenge_methods_supported:["S256"],scopes_supported:scopes};
}
export function resourceMetadata(req:Request){
 return {resource:oauthResource(req),authorization_servers:[oauthOrigin(req)],
  scopes_supported:scopes,bearer_methods_supported:["header"]};
}
async function client(db:Store,id:string){
 const row=await db.get<OAuthClient>("SELECT * FROM oauth_clients WHERE id=?",id);
 if(!row)throw new AppError(400,"Unknown OAuth client.","invalid_client");
 return row;
}
async function validateAuthorization(db:Store,params:URLSearchParams,req:Request){
 const id=params.get("client_id")??"";
 const application=await client(db,id);
 const callback=params.get("redirect_uri")??"";
 if(!(JSON.parse(application.redirect_uris) as string[]).includes(callback))
  throw new AppError(400,"Unregistered OAuth callback.","invalid_redirect_uri");
 if(params.get("response_type")!=="code")throw new AppError(400,"Only authorization code is supported.","unsupported_response_type");
 const challenge=params.get("code_challenge")??"";
 if(params.get("code_challenge_method")!=="S256"||!/^[A-Za-z0-9_-]{43}$/.test(challenge))
  throw new AppError(400,"PKCE S256 is required.","invalid_request");
 const target=params.get("resource")??oauthResource(req);
 if(target!==oauthResource(req))throw new AppError(400,"Invalid MCP resource.","invalid_target");
 const requested=(params.get("scope")?.trim()||"lists:read lists:write offline_access").split(/\s+/);
 if(requested.some(scope=>!scopes.includes(scope)))throw new AppError(400,"Unsupported OAuth scope.","invalid_scope");
 return {clientId:id,clientName:application.client_name,callback,challenge,target,scope:requested.join(" "),state:params.get("state")??""};
}
function tokenPair(clientId:string,userId:string,scope:string,target:string){
 const access=token(),refresh=token(),ts=now();
 const issued=new Date(Date.now()+3600_000).toISOString();
 const refreshUntil=new Date(Date.now()+400*86400_000).toISOString();
 return {
  access,refresh,ts,issued,refreshUntil,clientId,userId,scope,target,
  response:{access_token:access,token_type:"Bearer",expires_in:3600,refresh_token:refresh,scope}
 };
}
export async function oauthIdentity(db:Store,bearer:string,req:Request){
 const row=await db.get<OAuthToken>("SELECT * FROM oauth_tokens WHERE access_hash=?",await hash(bearer));
 if(!row||row.revoked_at||row.expires_at<now()||row.resource!==oauthResource(req))return undefined;
 return row;
}
export async function oauthRoute(req:Request,db:Store,headers=new Headers()):Promise<Response|null>{
 const path=new URL(req.url).pathname,verb=req.method.toUpperCase();
 if(path==="/.well-known/oauth-authorization-server"&&verb==="GET")return json(oauthMetadata(req),200,headers);
 if((path==="/.well-known/oauth-protected-resource"||path==="/.well-known/oauth-protected-resource/mcp")&&verb==="GET")
  return json(resourceMetadata(req),200,headers);
 if(path==="/oauth/client"&&verb==="GET"){
  const query=new URL(req.url).searchParams;
  const record=await client(db,query.get("client_id")??"");
  const callback=query.get("redirect_uri")??"";
  if(!(JSON.parse(record.redirect_uris) as string[]).includes(callback))
   throw new AppError(400,"Unregistered OAuth callback.","invalid_redirect_uri");
  const trust=redirectTrust(record.client_name,callback);
  return json({clientName:record.client_name,redirectHost:trust.host,verified:trust.verified,local:trust.local},200,headers);
 }
 if(path==="/oauth/register"&&verb==="POST"){
  await consumeLimits(db,[
   {key:"oauth-register:"+publicIp(req),max:10,windowMs:minutes(60)},
   {key:"oauth-register",max:1000,windowMs:minutes(60)}
  ],"Client registrations temporarily limited.");
  const parsed=registration.safeParse(await readJson(req));
  if(!parsed.success)throw new AppError(400,"Invalid OAuth client registration.","invalid_client_metadata");
  const urls=[...new Set(parsed.data.redirect_uris.map(validRedirect))],id=uuid();
  assertHonestName(parsed.data.client_name,urls);
  await db.run(`DELETE FROM oauth_clients WHERE created_at<?
    AND NOT EXISTS(SELECT 1 FROM oauth_tokens WHERE client_id=oauth_clients.id)
    AND NOT EXISTS(SELECT 1 FROM oauth_codes WHERE client_id=oauth_clients.id)`,new Date(Date.now()-86_400_000).toISOString());
  await db.run("INSERT INTO oauth_clients(id,client_name,redirect_uris,created_at) VALUES(?,?,?,?)",
   id,parsed.data.client_name,JSON.stringify(urls),now());
  return json({client_id:id,client_name:parsed.data.client_name,client_id_issued_at:Math.floor(Date.now()/1000),
   redirect_uris:urls,grant_types:["authorization_code","refresh_token"],
   response_types:["code"],token_endpoint_auth_method:"none"},201,headers);
 }
 if(path==="/oauth/authorize"&&verb==="GET"){
  const params=new URL(req.url).searchParams;
  await validateAuthorization(db,params,req);
  const user=await (async()=>{try{return await requireUser(db,req,headers);}catch(error){
   if(error instanceof AppError&&error.status===401)return undefined;throw error;}})();
  if(!user)return redirect("/login?next="+encodeURIComponent("/oauth/authorize?"+params.toString()),302,headers);
  return redirect("/connect?"+params.toString(),302,headers);
 }
 if(path==="/oauth/authorize"&&verb==="POST"){
  assertSameOrigin(req);
  const user=await requireUser(db,req,headers);
  const form=new URLSearchParams(await readBody(req,8192));
  const spec=await validateAuthorization(db,form,req);
  const callback=new URL(spec.callback);
  if(form.get("decision")!=="approve"){
   callback.searchParams.set("error","access_denied");
   if(spec.state)callback.searchParams.set("state",spec.state);
   return redirect(callback.href,303,headers);
  }
  const raw=token();
  await db.run("INSERT INTO oauth_codes(code_hash,client_id,user_id,redirect_uri,code_challenge,scope,resource,expires_at) VALUES(?,?,?,?,?,?,?,?)",
   await hash(raw),spec.clientId,user.id,spec.callback,spec.challenge,spec.scope,spec.target,new Date(Date.now()+300000).toISOString());
  callback.searchParams.set("code",raw);
  if(spec.state)callback.searchParams.set("state",spec.state);
  return redirect(callback.href,303,headers);
 }
 if(path==="/oauth/token"&&verb==="POST"){
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
   throw new AppError(415,"Token endpoint expects form encoding.","invalid_request");
  const form=new URLSearchParams(await readBody(req,8192)),clientId=form.get("client_id")??"";
  await client(db,clientId);
  if(form.get("grant_type")==="authorization_code"){
   const raw=form.get("code")??"",verifier=form.get("code_verifier")??"";
   if(!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier))throw new AppError(400,"Invalid verifier.","invalid_grant");
   const codeHash=await hash(raw);
   const grant=await db.get<OAuthGrant>("SELECT * FROM oauth_codes WHERE code_hash=?",codeHash);
   if(!grant||grant.client_id!==clientId||grant.used_at||grant.expires_at<now()||
    grant.redirect_uri!==(form.get("redirect_uri")??"")||grant.resource!==(form.get("resource")??oauthResource(req)))
    throw new AppError(400,"Invalid or expired authorization code.","invalid_grant");
   if(!secureEqual(await pkceChallenge(verifier),grant.code_challenge))
    throw new AppError(400,"PKCE verifier mismatch.","invalid_grant");
   const pair=tokenPair(clientId,grant.user_id,grant.scope,grant.resource);
   const familyId=uuid();
   const stamp=now()+":"+token().slice(0,10);
   const result=await db.batch([
    {sql:"UPDATE oauth_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL AND expires_at>?",
     values:[stamp,codeHash,now()]},
    {sql:`INSERT INTO oauth_tokens(access_hash,refresh_hash,client_id,user_id,scope,resource,expires_at,refresh_expires_at,created_at,family_id)
      SELECT ?,?,?,?,?,?,?,?,?,? FROM oauth_codes WHERE code_hash=? AND used_at=?`,
     values:[await hash(pair.access),await hash(pair.refresh),clientId,pair.userId,pair.scope,pair.target,pair.issued,pair.refreshUntil,pair.ts,familyId,codeHash,stamp]}
   ]);
   if(result[0]?.meta.changes!==1||result[1]?.meta.changes!==1)
    throw new AppError(400,"Authorization code already consumed.","invalid_grant");
   return json(pair.response,200,headers);
  }
  if(form.get("grant_type")==="refresh_token"){
   const refreshHash=await hash(form.get("refresh_token")??"");
   const old=await db.get<OAuthToken>("SELECT * FROM oauth_tokens WHERE refresh_hash=?",refreshHash);
   if(!old||old.client_id!==clientId||old.refresh_expires_at<now()||
    old.resource!==(form.get("resource")??oauthResource(req)))
    throw new AppError(400,"Invalid refresh token.","invalid_grant");
   if(old.revoked_at){
    await db.run("UPDATE oauth_tokens SET revoked_at=? WHERE family_id=? AND revoked_at IS NULL",now(),old.family_id);
    throw new AppError(400,"Refresh token already used.","invalid_grant");
   }
   const pair=tokenPair(clientId,old.user_id,old.scope,old.resource);
   const nonce=now()+":"+token().slice(0,10);
   const result=await db.batch([
    {sql:"UPDATE oauth_tokens SET revoked_at=? WHERE refresh_hash=? AND revoked_at IS NULL AND refresh_expires_at>?",
     values:[nonce,refreshHash,now()]},
    {sql:`INSERT INTO oauth_tokens(access_hash,refresh_hash,client_id,user_id,scope,resource,expires_at,refresh_expires_at,created_at,family_id)
      SELECT ?,?,?,?,?,?,?,?,?,? FROM oauth_tokens WHERE refresh_hash=? AND revoked_at=?`,
     values:[await hash(pair.access),await hash(pair.refresh),clientId,pair.userId,pair.scope,pair.target,pair.issued,pair.refreshUntil,pair.ts,old.family_id,refreshHash,nonce]}
   ]);
   if(result[0]?.meta.changes!==1||result[1]?.meta.changes!==1){
    await db.run("UPDATE oauth_tokens SET revoked_at=? WHERE family_id=? AND revoked_at IS NULL",now(),old.family_id);
    throw new AppError(400,"Refresh token already used.","invalid_grant");
   }
   return json(pair.response,200,headers);
  }
  throw new AppError(400,"Unsupported grant type.","unsupported_grant_type");
 }
 if(path==="/oauth/revoke"&&verb==="POST"){
  const form=new URLSearchParams(await readBody(req,8192)),clientId=form.get("client_id")??"";
  await client(db,clientId);
  const value=await hash(form.get("token")??"");
  await db.run("UPDATE oauth_tokens SET revoked_at=? WHERE client_id=? AND (access_hash=? OR refresh_hash=?)",
   now(),clientId,value,value);
  return json({},200,headers);
 }
 return null;
}
