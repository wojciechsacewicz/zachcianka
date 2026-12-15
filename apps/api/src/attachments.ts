import { AppError } from "./security.js";

export const MAX_IMAGE_BYTES=300*1024;
export type UploadedImage={bytes:Uint8Array;contentType:"image/jpeg"|"image/webp";width:number;height:number};
const invalid=()=>new AppError(400,"Choose a valid JPEG or WebP image up to 2048 pixels.","invalid_image");
export function validateImage(bytes:Uint8Array,contentType:string):{width:number;height:number}{
 if(bytes.byteLength===0||bytes.byteLength>MAX_IMAGE_BYTES)throw new AppError(413,"Images must be no larger than 300 KiB.","image_too_large");
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let width=0,height=0,encodedImage=false;
 if(contentType==="image/jpeg"){
  if(bytes.length<12||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw invalid();
  let offset=2;
  while(offset+4<=bytes.length){
   if(bytes[offset++]!==255)throw invalid();
   while(bytes[offset]===255)offset++;
   if(offset+3>bytes.length)throw invalid();
   const marker=bytes[offset++];
   if(marker===0xda){const size=view.getUint16(offset);if(size<6||offset+size>=bytes.length-2)throw invalid();encodedImage=true;break;}
   if(marker===0xd9)break;
   if(marker===undefined||marker===0||marker===0xd8)throw invalid();
   const size=view.getUint16(offset);
   if(size<2||offset+size>bytes.length)throw invalid();
   if([0xc0,0xc1,0xc2].includes(marker)){
    if(size<8||size!==8+3*(bytes[offset+7]??0))throw invalid();
    height=view.getUint16(offset+3);width=view.getUint16(offset+5);
   }
   offset+=size;
  }
 }else if(contentType==="image/webp"){
  const tag=(start:number)=>String.fromCharCode(...bytes.subarray(start,start+4));
  if(bytes.length<30||tag(0)!=="RIFF"||tag(8)!=="WEBP"||view.getUint32(4,true)+8!==bytes.length)throw invalid();
  let offset=12;
  while(offset+8<=bytes.length){
   const kind=tag(offset),size=view.getUint32(offset+4,true),data=offset+8;
   if(data+size>bytes.length)throw invalid();
   if(kind==="VP8 "&&size>=11&&bytes[data+3]===157&&bytes[data+4]===1&&bytes[data+5]===42){width=view.getUint16(data+6,true)&16383;height=view.getUint16(data+8,true)&16383;encodedImage=true;}
   if(kind==="VP8L"&&size>=6&&bytes[data]===47){const bits=view.getUint32(data+1,true);width=(bits&16383)+1;height=((bits>>>14)&16383)+1;encodedImage=true;}
   if(kind==="VP8X"&&size===10){width=1+(bytes[data+4]??0)+((bytes[data+5]??0)<<8)+((bytes[data+6]??0)<<16);height=1+(bytes[data+7]??0)+((bytes[data+8]??0)<<8)+((bytes[data+9]??0)<<16);}
   if(width>2048||height>2048)throw invalid();
   offset=data+size+(size%2);
  }
  if(offset!==bytes.length)throw invalid();
 }else throw new AppError(415,"Choose a JPEG or WebP image.","unsupported_image");
 if(!encodedImage||width<1||height<1||width>2048||height>2048)throw invalid();
 return {width,height};
}
const keptJpegMarkers=new Set([0xe0,0xe2,0xee]);
function stripJpeg(bytes:Uint8Array){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts:Uint8Array[]=[bytes.subarray(0,2)];
 let offset=2;
 while(offset<bytes.length){
  const start=offset;
  offset++;
  while(bytes[offset]===255)offset++;
  const marker=bytes[offset++]!;
  if(marker===0xda||marker===0xd9){parts.push(bytes.subarray(start));break;}
  const end=offset+view.getUint16(offset);
  const metadata=(marker>=0xe1&&marker<=0xef&&!keptJpegMarkers.has(marker))||marker===0xfe;
  if(!metadata)parts.push(bytes.subarray(start,end));
  offset=end;
 }
 return concat(parts);
}
function stripWebp(bytes:Uint8Array){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts:Uint8Array[]=[];
 let offset=12;
 while(offset+8<=bytes.length){
  const kind=String.fromCharCode(...bytes.subarray(offset,offset+4)),size=view.getUint32(offset+4,true);
  const end=offset+8+size+(size%2);
  if(kind==="VP8X"){const chunk=bytes.slice(offset,end);chunk[8]=chunk[8]!&~0x0c;parts.push(chunk);}
  else if(kind!=="EXIF"&&kind!=="XMP ")parts.push(bytes.subarray(offset,end));
  offset=end;
 }
 const body=concat(parts),out=new Uint8Array(body.length+12);
 out.set(bytes.subarray(0,12));out.set(body,12);
 new DataView(out.buffer).setUint32(4,out.length-8,true);
 return out;
}
function concat(parts:Uint8Array[]){
 const out=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));
 let offset=0;
 for(const part of parts){out.set(part,offset);offset+=part.length;}
 return out;
}
export function cleanImage(bytes:Uint8Array,contentType:string){
 validateImage(bytes,contentType);
 const clean=contentType==="image/jpeg"?stripJpeg(bytes):stripWebp(bytes);
 return {bytes:clean,...validateImage(clean,contentType)};
}
export async function readImage(request:Request):Promise<UploadedImage>{
 const contentType=request.headers.get("content-type")?.split(";")[0]?.trim();
 if(contentType!=="image/jpeg"&&contentType!=="image/webp")throw new AppError(415,"Choose a JPEG or WebP image.","unsupported_image");
 if(!request.body)throw invalid();
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];
 let length=0;
 try{
  while(true){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_IMAGE_BYTES){await reader.cancel();throw new AppError(413,"Images must be no larger than 300 KiB.","image_too_large");}chunks.push(value);}
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return {bytes,contentType,...validateImage(bytes,contentType)};
}
