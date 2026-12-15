import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { generateVapidKeys } from "@mmmike/web-push/vapid";
import { z } from "zod";

function wrangler(args:string[],input?:string){
 return spawnSync("bun",[
  fileURLToPath(new URL("../../../scripts/cloudflare.ts",import.meta.url)),"secret",...args
 ],{input,encoding:"utf8",stdio:["pipe","pipe","pipe"],env:process.env});
}
const listed=wrangler(["list","--format","json"]);
if(listed.status!==0){
 console.error("Could not inspect Worker secrets. Verify authentication and deploy the Worker before configuring Web Push.");
 process.exitCode=1;
}else{
 const secrets=z.array(z.object({name:z.string()})).parse(JSON.parse(listed.stdout));
 const publicExists=secrets.some(secret=>secret.name==="VAPID_PUBLIC_KEY");
 const privateExists=secrets.some(secret=>secret.name==="VAPID_PRIVATE_KEY");
 if(publicExists&&privateExists){
  console.log("Web Push credentials already exist. Preserving the current VAPID keys.");
 }else if(publicExists||privateExists){
  console.error("Only one VAPID secret exists. Repair the existing key pair explicitly; automatic rotation is disabled.");
  process.exitCode=1;
 }else{
  const vapid=await generateVapidKeys();
  const stored=wrangler(["bulk"],JSON.stringify({VAPID_PUBLIC_KEY:vapid.publicKey,VAPID_PRIVATE_KEY:vapid.privateKey}));
  if(stored.status!==0){
   console.error("Web Push credentials were not confirmed stored. Inspect Worker secret names before retrying.");
   process.exitCode=1;
  }else console.log("Stored both VAPID credentials together in Cloudflare Workers secrets.");
 }
}
