import { AppError } from "./security.js";

export function json(data:unknown,status=200,headers=new Headers()){
 const responseHeaders=new Headers(headers);
 responseHeaders.set("Content-Type","application/json; charset=utf-8");
 responseHeaders.set("Cache-Control","no-store");
 responseHeaders.set("X-Content-Type-Options","nosniff");
 return new Response(JSON.stringify(data),{status,headers:responseHeaders});
}
export function redirect(location:string,status=303,headers=new Headers()){
 const responseHeaders=new Headers(headers);
 responseHeaders.set("Location",location);
 responseHeaders.set("Cache-Control","no-store");
 return new Response(null,{status,headers:responseHeaders});
}
export function fail(error:unknown,headers=new Headers()){
 const typed=error instanceof AppError?error:new AppError(500,"An unexpected error occurred.","internal_error");
 if(!(error instanceof AppError))console.error("Zachcianka request failed",typed.code);
 return json({error:typed.code,message:typed.message},typed.status,headers);
}
export async function readBody(request:Request,max=32768):Promise<string>{
 const length=Number(request.headers.get("Content-Length")??0);
 if(Number.isFinite(length)&&length>max)throw new AppError(413,"Request is too large.","body_too_large");
 if(!request.body)return "";
 const reader=request.body.getReader();
 const parts:Uint8Array[]=[];let size=0;
 try {
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>max)throw new AppError(413,"Request is too large.","body_too_large");
   parts.push(value);
  }
  const data=new Uint8Array(size);
  let offset=0;
  for(const part of parts){data.set(part,offset);offset+=part.length;}
  return new TextDecoder().decode(data);
 }finally {reader.releaseLock();}
}
export async function readJson(request:Request){
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
  throw new AppError(415,"Use JSON.","unsupported_media_type");
 try{return JSON.parse(await readBody(request)) as unknown;}
 catch(error){if(error instanceof AppError)throw error;throw new AppError(400,"Invalid JSON.","invalid_json");}
}
