import { z } from "zod";
import { redirectTrust } from "./oauth.js";
import { AppError, consumeLimits, minutes, passwordCheckOrDelay, passwordHash, sessionHash } from "./security.js";
import { Store, now, type User } from "./storage.js";

export const passwordInput=z.string().min(10).max(256);
export const passwordChange=z.object({current:z.string().min(1).max(256),next:passwordInput}).strict();
export const passwordConfirmation=z.object({password:z.string().min(1).max(256)}).strict();

async function confirmPassword(db:Store,user:User,password:string,action:string){
 await consumeLimits(db,[{key:`${action}:${user.id}`,max:5,windowMs:minutes(15)}]);
 if(!(await passwordCheckOrDelay(password,user.password_hash)))
  throw new AppError(403,"Confirm your current password.","invalid_password");
}

export async function changePassword(db:Store,user:User,request:Request,{current,next}:z.infer<typeof passwordChange>){
 await confirmPassword(db,user,current,"change-password");
 const [updated]=await db.batch([
  {sql:"UPDATE users SET password_hash=? WHERE id=? AND password_hash=?",values:[await passwordHash(next),user.id,user.password_hash]},
  {sql:"DELETE FROM sessions WHERE user_id=? AND token_hash<>? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash<>?)",values:[user.id,await sessionHash(request),user.id,user.password_hash]}
 ]);
 if(updated?.meta.changes!==1)throw new AppError(409,"Your password changed. Reload and try again.","password_changed");
}

export async function deleteAccount(db:Store,user:User,password:string){
 await confirmPassword(db,user,password,"delete-account");
 await db.run("DELETE FROM users WHERE id=?",user.id);
}

export async function connectedApps(db:Store,user:User){
 const rows=await db.all<{id:string;client_name:string;redirect_uris:string;connected_at:string}>(
  `SELECT c.id,c.client_name,c.redirect_uris,MIN(t.created_at) AS connected_at
   FROM oauth_tokens t JOIN oauth_clients c ON c.id=t.client_id
   WHERE t.user_id=? AND t.revoked_at IS NULL AND t.refresh_expires_at>?
   GROUP BY c.id ORDER BY connected_at DESC`,user.id,now());
 return rows.map(row=>{
  const [redirect]=JSON.parse(row.redirect_uris) as string[];
  const trust=redirectTrust(row.client_name,redirect!);
  return {id:row.id,name:row.client_name,host:trust.host,verified:trust.verified,connectedAt:row.connected_at};
 });
}

export async function disconnectApp(db:Store,user:User,clientId:string){
 const ts=now();
 await db.batch([
  {sql:"UPDATE oauth_tokens SET revoked_at=? WHERE user_id=? AND client_id=? AND revoked_at IS NULL",values:[ts,user.id,clientId]},
  {sql:"UPDATE oauth_codes SET used_at=? WHERE user_id=? AND client_id=? AND used_at IS NULL",values:[ts,user.id,clientId]}
 ]);
}
