import { z } from "zod";

/** Only public HTTPS images are embedded. Image URLs are never fetched by our Worker. */
export const publicImageUrl=z.url().max(2048).refine(value=>{
 try{
  const url=new URL(value);
  const host=url.hostname.toLowerCase().replace(/\.$/,"");
  return url.protocol==="https:"&&!url.username&&!url.password&&!url.port
   &&host.includes(".")&&host!=="localhost"&&!host.endsWith(".localhost")&&!host.endsWith(".local")
   &&!host.endsWith(".internal")&&!host.startsWith("[")
   &&!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
 }catch{return false;}
},"Use a public direct HTTPS image URL (not a local address).");

const text=z.string().trim().min(1).max(1500);
const label=z.string().trim().min(1).max(120);
const lines=z.array(z.string().trim().min(1).max(260)).min(1).max(35);
const galleryImage=z.object({url:publicImageUrl,alt:label,caption:label.optional()}).strict();
const tableBlock=z.object({type:z.literal("table"),title:label.optional(),headers:z.array(label).min(2).max(4),rows:z.array(z.array(z.string().trim().min(1).max(260)).min(2).max(4)).min(1).max(12)}).strict().refine(value=>value.rows.every(row=>row.length===value.headers.length),"Every table row must match the header width.");

export const richNoteBlocks=z.array(z.discriminatedUnion("type",[
 z.object({type:z.literal("lead"),text,meta:label.optional()}).strict(),
 z.object({type:z.literal("image"),url:publicImageUrl,alt:label,caption:label.optional(),sourceUrl:publicImageUrl.optional()}).strict(),
 z.object({type:z.literal("heading"),text:label}).strict(),
 // Equivalent block shapes share one discriminator enum to reduce MCP JSON Schema size.
 z.object({type:z.enum(["paragraph","tip"]),text}).strict(),
 z.object({type:z.enum(["ingredients","steps","checklist"]),items:lines,title:label.optional()}).strict(),
 z.object({type:z.literal("card"),title:label,text,url:publicImageUrl.optional()}).strict(),
 z.object({type:z.literal("gallery"),images:z.array(galleryImage).min(2).max(6)}).strict(),
 tableBlock
])).min(1).max(24)
 .refine(blocks=>blocks.reduce((count,block)=>count+(block.type==="image"?1:block.type==="gallery"?block.images.length:0),0)<=6,"Up to six images per rich layout.")
 .refine(blocks=>JSON.stringify(blocks).length<=19000,"Rich notes must fit the 20,000-character Markdown fallback.");

export type RichNoteBlocks=z.infer<typeof richNoteBlocks>;
export const wishRichBlocks=richNoteBlocks.refine(blocks=>richNoteMarkdown(blocks).length<=10000,"Item description Markdown fallback exceeds 10,000 characters.");
const literal=(s:string)=>JSON.stringify(s);

/** Deterministic OpenUI Lang keeps MCP input declarative, so no untrusted executable code enters the renderer. */
export function compileRichNote(blocks:RichNoteBlocks){
 const names=blocks.map((_,i)=>`block${i}`);
 const statements=blocks.map((block,i)=>{
  switch(block.type){
   case "lead":return `${names[i]} = NoteLead(${literal(block.text)}, ${literal(block.meta??"")})`;
   case "image":return `${names[i]} = NoteImage(${literal(block.url)}, ${literal(block.alt)}, ${literal(block.caption??"")}, ${literal(block.sourceUrl??"")})`;
   case "heading":return `${names[i]} = NoteHeading(${literal(block.text)})`;
   case "paragraph":return `${names[i]} = NoteParagraph(${literal(block.text)})`;
   case "ingredients":return `${names[i]} = NoteIngredients(${JSON.stringify(block.items)}, ${literal(block.title??"")})`;
   case "steps":return `${names[i]} = NoteSteps(${JSON.stringify(block.items)}, ${literal(block.title??"")})`;
   case "card":return `${names[i]} = NoteCard(${literal(block.title)}, ${literal(block.text)}, ${literal(block.url??"")})`;
   case "gallery":return `${names[i]} = NoteGallery(${JSON.stringify(block.images)})`;
   case "checklist":return `${names[i]} = NoteChecklist(${JSON.stringify(block.items)}, ${literal(block.title??"")})`;
   case "table":return `${names[i]} = NoteTable(${JSON.stringify(block.headers)}, ${JSON.stringify(block.rows)}, ${literal(block.title??"")})`;
   case "tip":return `${names[i]} = NoteTip(${literal(block.text)})`;
  }
 });
 return `root = NotePage([${names.join(", ")}])\n${statements.join("\n")}`;
}

const escapeMd=(value:string)=>value.replace(/\\/g,"\\\\").replace(/\|/g,"\\|").replace(/\[/g,"\\[").replace(/\]/g,"\\]").replace(/\r?\n/g," ");
/** Plain Markdown fallback is readable by older clients and accessible if OpenUI fails to render. */
export function richNoteMarkdown(blocks:RichNoteBlocks){
 return blocks.map(block=>{
  switch(block.type){
   case "lead":return `${block.text}${block.meta?`\n\n${block.meta}`:""}`;
   case "image":return `![${block.alt}](${block.url})${block.caption?`\n\n*${block.caption}*`:""}`;
   case "heading":return `## ${block.text}`;
   case "paragraph":return block.text;
   case "ingredients":return `${block.title?`## ${block.title}\n\n`:""}${block.items.map(item=>`- ${item}`).join("\n")}`;
   case "steps":return `${block.title?`## ${block.title}\n\n`:""}${block.items.map((item,i)=>`${i+1}. ${item}`).join("\n")}`;
   case "card":return `### ${block.title}\n\n${block.text}${block.url?`\n\n${block.url}`:""}`;
   case "gallery":return block.images.map(image=>`![${escapeMd(image.alt)}](${image.url})${image.caption?`\n\n*${image.caption}*`:""}`).join("\n\n");
   case "checklist":return `${block.title?`## ${block.title}\n\n`:""}${block.items.map(item=>`- [ ] ${item}`).join("\n")}`;
   case "table":return `${block.title?`## ${block.title}\n\n`:""}| ${block.headers.map(escapeMd).join(" | ")} |\n| ${block.headers.map(()=>"---").join(" | ")} |\n${block.rows.map(row=>`| ${row.map(escapeMd).join(" | ")} |`).join("\n")}`;
   case "tip":return `> ${block.text}`;
  }
 }).join("\n\n");
}

export function richNoteColumns(rich:RichNoteBlocks|undefined|null,body:string,previous?:{rich_content:string|null;cover_url:string|null}){
 if(rich===undefined)return {body,rich_content:previous?.rich_content??null,cover_url:previous?.cover_url??null};
 if(rich===null)return {body,rich_content:null,cover_url:null};
 return {body:richNoteMarkdown(rich),rich_content:compileRichNote(rich),
  cover_url:rich.flatMap(block=>block.type==="image"?[block.url]:block.type==="gallery"?block.images.map(image=>image.url):[])[0]??null};
}

export function editedNoteColumns(input:{body?:string;rich?:RichNoteBlocks|null},previous:{body:string;rich_content:string|null;cover_url:string|null}){
 // Editing the plain text intentionally converts a rich note to Markdown, avoiding stale visual content.
 if(input.body!==undefined&&input.rich===undefined)return {body:input.body,rich_content:null,cover_url:null};
 return richNoteColumns(input.rich,input.body??previous.body,previous);
}
