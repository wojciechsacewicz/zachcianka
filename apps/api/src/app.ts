import type { Env } from "./push.js";
import { Store } from "./storage.js";
import { oauthRoute } from "./oauth.js";
import { createApi, type WaitUntil } from "./router.js";
import { createMcpEndpoint } from "./mcp.js";
import { createPushGateway, type PushDelivery } from "./push.js";
import { fail } from "./http.js";
import { AppError } from "./security.js";

/** One Fetch-compatible request handler for Cloudflare Workers and tests. */
export function createApp(env:Env,waitUntil?:WaitUntil,pushDelivery?:PushDelivery){
 const db=new Store(env.DB);
 const push=createPushGateway(db,env,pushDelivery);

 return async(request:Request):Promise<Response>=>{
  const headers=new Headers();
  try{
   const path=new URL(request.url).pathname;
   if(path==="/mcp")return createMcpEndpoint(db,push)(request);
   const response=path.startsWith("/api/")
    ? await createApi(db,env,push,waitUntil)(request,headers)
    : await oauthRoute(request,db,headers);
   if(response)return response;
   return fail(new AppError(404,"Route not found.","not_found"),headers);
  }catch(problem){return fail(problem,headers);}
 };
}
export function handleRequest(request:Request,env:Env,waitUntil?:WaitUntil){
 return createApp(env,waitUntil)(request);
}
