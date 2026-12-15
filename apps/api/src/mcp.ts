import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as Effect from "effect/Effect";
import { z } from "zod";
import { Buffer } from "node:buffer";
import { MAX_IMAGE_BYTES, validateImage } from "./attachments.js";
import { hash } from "./security.js";
import { Store, uuid } from "./storage.js";
import { oauthIdentity, oauthResource } from "./oauth.js";
import { messagePayload, pushReport, type PushGateway } from "./push.js";
import { NotificationsService, notificationInput } from "./notifications.js";
import { ZachciankaService, emojiInput, itemInput, itemPatch, listInput, noteInput, noteRestPatch } from "./services.js";
import { richNoteBlocks } from "./rich-notes.js";
import { searchItems, readItem, mutateItems } from "./mcp-items.js";
import { getPublicProfile } from "./profiles.js";
import { appGuide, guideInput } from "./mcp-guide.js";
import { noteSummaries, readNote } from "./shared-notes.js";

const output=(data:unknown)=>({content:[{type:"text" as const,text:JSON.stringify(data)}]});
const error=(cause:unknown)=>({isError:true,content:[{type:"text" as const,text:cause instanceof Error?cause.message:"Operation failed"}]});
async function perform<A>(program:Effect.Effect<A,unknown>){
 const result=await Effect.runPromise(Effect.match(program,{
  onSuccess:value=>({ok:true as const,value}),
  onFailure:problem=>({ok:false as const,problem})
 }));
 if(!result.ok)throw result.problem;
 return result.value;
}

const agentInstructions=[
 "Manage shared wishes, groceries, checklists, notes and private notifications. Use the user's language and specific emoji; never invent facts, links, quantities or IDs.",
 "For human UI steps use get_app_guide in the user's language. After a successful save with app_url, return [Tutaj jest moja zmiana](exact url) using that URL verbatim. Never invent links or give senders recipient-only links. send_notification returns no message link.",
 "For additions use a known list ID, exact name or kind directly; clarify genuine ambiguity. Use search_items for compact reads, get_item for full details. Batch related writes. Retry with the same operation ID; after an unclear timeout verify saved state.",
 "OpenUI IS SUPPORTED for all items and notes, rendered in Zachcianka with a Markdown fallback. Use rich blocks for structured guides, recipes or comparisons; plain text for simple items. Never invent image URLs or erase existing rich content unintentionally.",
 "Use add_screenshot for private images. Get attachment IDs from get_item or get_note, then get_screenshot only when needed.",
 "Use list_notes with compact:true to discover notes and partners, get_note for full details; add_sticky_note only for list-scoped notes. Edits require the current revision. Push acceptance does not guarantee device delivery."
].join("\n");

// Keep the full Zod UUID/date validators at runtime; advertise standard formats
// instead of duplicating Zod's long format regexes in every tool schema.
const uuidValidator=z.uuid(),dateValidator=z.iso.date();
const mcpUuid=z.string().refine(value=>uuidValidator.safeParse(value).success,"Expected a UUID.").meta({format:"uuid"});
const mcpDate=z.string().refine(value=>dateValidator.safeParse(value).success,"Expected YYYY-MM-DD.").meta({format:"date"}).nullable();
const mcpItemPatch=itemPatch.extend({dueDate:mcpDate.optional()});

const agentItem=z.object({
 title:itemInput.shape.title.describe("Concise name and explicit quantity; no emoji in title."),
 emoji:emojiInput.describe("One specific Unicode emoji, e.g. 🥛 for milk."),
 note:itemInput.shape.note.describe("Optional Markdown description."),
 rich:itemInput.shape.rich.describe("OpenUI blocks generate the Markdown description."),
 priority:itemInput.shape.priority.describe("Priority: 1=someday, 2=want, 3=strongly want."),
 dueDate:mcpDate.default(null).describe("Requested deadline, YYYY-MM-DD or null.")
}).strict();
const listSelector=z.object({
 list_id:mcpUuid.optional().describe("Known list ID, instead of name/kind."),
 list_name:z.string().trim().min(1).max(80).optional().describe("Exact list name, if known."),
 list_kind:z.enum(["wishes","shopping","checklist"]).optional().describe("List kind; resolves only when unique.")
});
const agentNote=z.object({
 title:noteInput.shape.title.describe("Short meaningful title in the user's language; do not add gratuitous emoji."),
 body:noteInput.shape.body.describe("Clean, useful Markdown with logical headings/bullets only as needed. Preserve all requested details; no boilerplate."),
 rich:noteInput.shape.rich.describe("OpenUI blocks generate the Markdown body."),
 color:noteInput.shape.color.describe("Optional paper color; use default unless a color was requested.")
}).strict();

export function createMcpEndpoint(db:Store,push:PushGateway){
 const service=new ZachciankaService(db),notifications=new NotificationsService(db);
 const createHandler=(identity:NonNullable<Awaited<ReturnType<typeof oauthIdentity>>>,origin:string)=>createMcpHandler(async()=>{
  const user=await db.user(identity.user_id);
  const scopes=new Set(identity.scope.split(" "));
  const allow=(scope:"lists:read"|"lists:write"|"notifications:read"|"notifications:send")=>{
   if(!user||!scopes.has(scope))throw Error("Insufficient OAuth permissions: "+scope+". Reconnect and approve this scope.");
   return user;
  };
  const mcp=new McpServer({name:"zachcianka",version:"1.3.0"},{instructions:agentInstructions});

  const linked=(data:object,params:Record<string,string>)=>output({...data,app_url:origin+"/?"+new URLSearchParams(params)});
  const savedNote=(note:{id:string})=>linked(note,{note:note.id});
  const bulk=({commonList,...result}:Awaited<ReturnType<typeof mutateItems>>)=>
   linked(result,commonList?{list:commonList}:{view:"lists"});

  mcp.registerTool("get_app_guide",{
   description:"Explain how to use Zachcianka in the human UI. Localized steps, limits and exact app link. Omit topic to discover topics.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:guideInput.extend({profile_id:mcpUuid.optional().describe("For profile only. Contact ID from list_notification_recipients.")}).strict()
  },async({profile_id,...input})=>{
   try{
    if(profile_id){
     if(input.topic!=="profile")throw Error("Use profile_id only with topic profile.");
     await getPublicProfile(db,allow("notifications:send"),profile_id);
    }
    return output(appGuide(origin,input,profile_id===user?.id?undefined:profile_id));
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("list_lists",{
   description:"Discover accessible lists with IDs, kind, role and count.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({include_archived:z.boolean().optional().describe("Include archived lists for discovery; they cannot be edited.")})
  },async({include_archived})=>{
   try{
    const lists=await db.lists(allow("lists:read").id);
    return output(lists.filter(list=>include_archived||!list.archived_at).map(list=>({
     id:list.id,name:list.name,kind:list.kind,owner:list.owner_name,archived:Boolean(list.archived_at),role:list.role,
     item_count:list.item_count
    })));
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("get_list",{
   description:"Read a list, items, members and list-scoped notes. Includes OpenUI content; use list_notes for person-shared notes.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({list_id:mcpUuid.describe("Authorized list ID.")})
  },async({list_id})=>{
   try{return linked(await perform(service.detail(allow("lists:read"),list_id)),{list:list_id});}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("create_list",{
   description:"Create a wish, shopping or checklist list; optionally invite a known username with an explicit role.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},
   inputSchema:listInput
  },async(input)=>{
   try{
    const actor=allow("lists:write"),list=await perform(service.createList(actor,input));
    let notification;
    if(input.shareWith){
     try{
      const recipient=await db.byUsername(input.shareWith.username);
      if(recipient)notification=pushReport(await push.users([recipient.id],{title:"Zachcianka",body:actor.display_name+" invited you to "+list.name,url:"/?view=lists",icon:"bell"}));
     }catch{notification={status:"delivery_failed",delivered:false};}
    }
    return linked({id:list.id,name:list.name,kind:list.kind,notification},{list:list.id});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("update_list",{
   description:"Rename, change emoji, archive or restore an owned list. Select by ID, exact name or kind.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:listSelector.extend({changes:z.object({
    name:listInput.shape.name.optional(),emoji:emojiInput.optional(),archived:z.boolean().optional()
   }).strict()}).strict()
  },async({list_id,list_name,list_kind,changes})=>{
   try{
    const actor=allow("lists:write"),list=await perform(service.resolveList(actor,{list_id,list_name,list_kind},"owner",true));
    if(!Object.keys(changes).length)throw Error("Provide at least one changed field.");
    const updated=await perform(service.updateList(actor,list.id,changes));
    return linked({id:updated.id,name:updated.name,emoji:updated.emoji,archived:Boolean(updated.archived_at)},{list:updated.id});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("delete_list",{
   description:"Permanently delete an owned, already archived list and its contents.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({list_id:mcpUuid}).strict()
  },async({list_id})=>{
   try{return linked(await perform(service.deleteList(allow("lists:write"),list_id)),{view:"archive"});}catch(cause){return error(cause);}
  });

  mcp.registerTool("list_members",{
   description:"Read members and permissions of an accessible list.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:listSelector.strict()
  },async(selector)=>{
   try{
    const list=await perform(service.resolveList(allow("lists:read"),selector,"read",true));
    return linked({list_id:list.id,members:await db.members(list.id)},{list:list.id,view:"members"});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("list_invitations",{
   description:"Read your pending incoming list invitations.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({}).strict()
  },async()=>{
   try{return output(await db.invitations(allow("lists:read").id));}catch(cause){return error(cause);}
  });

  mcp.registerTool("invite_to_list",{
   description:"Invite a known username to an owned active list. Default: completion-only for wishes, editor otherwise.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},
   inputSchema:listSelector.extend({
    username:listInput.shape.shareWith.unwrap().shape.username,
    role:z.enum(["editor","viewer","completer"]).optional()
   }).strict()
  },async({list_id,list_name,list_kind,username,role})=>{
   try{
    const actor=allow("lists:write"),list=await perform(service.resolveList(actor,{list_id,list_name,list_kind},"owner"));
    const invited=await perform(service.invite(actor,list.id,username,role));
    let notification;
    try{
     const recipient=await db.byUsername(username);
     if(recipient)notification=pushReport(await push.users([recipient.id],{title:"Zachcianka",body:actor.display_name+" invited you to "+list.name,url:"/?view=lists",icon:"bell"}));
    }catch{notification={status:"delivery_failed",delivered:false};}
    return linked({...invited,notification},{list:list.id,view:"members"});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("respond_to_invitation",{
   description:"Accept or decline a pending invitation belonging to you.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({invitation_id:mcpUuid,accept:z.boolean()}).strict()
  },async({invitation_id,accept})=>{
   try{return linked(await perform(service.respondInvite(allow("lists:write"),invitation_id,accept)),{view:"lists"});}catch(cause){return error(cause);}
  });

  mcp.registerTool("manage_list_access",{
   description:"Change a member role, remove a member, transfer ownership or leave a list. Member IDs come from list_members.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({
    list_id:mcpUuid,
    action:z.discriminatedUnion("type",[
     z.object({type:z.literal("change_role"),user_id:mcpUuid,role:z.enum(["editor","viewer","completer"])}).strict(),
     z.object({type:z.literal("remove"),user_id:mcpUuid}).strict(),
     z.object({type:z.literal("transfer"),user_id:mcpUuid}).strict(),
     z.object({type:z.literal("leave")}).strict()
    ])
   }).strict()
  },async({list_id,action})=>{
   try{
    const actor=allow("lists:write");
    switch(action.type){
     case "change_role":return linked(await perform(service.updateMemberAccess(actor,list_id,action.user_id,action.role)),{list:list_id,view:"members"});
     case "remove":return linked(await perform(service.removeMember(actor,list_id,action.user_id)),{list:list_id,view:"members"});
     case "transfer":return linked(await perform(service.transferList(actor,list_id,action.user_id)),{list:list_id,view:"members"});
     case "leave":return linked(await perform(service.leaveList(actor,list_id)),{view:"lists"});
    }
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("add_items",{
   description:"Add 1–30 items atomically. Choose list by ID, exact name or kind. Use specific emoji; Markdown or rich OpenUI on any list. Notify defaults TRUE (one aggregate push); reuse operation_id on retry.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},
   inputSchema:listSelector.extend({
    items:z.array(agentItem).min(1).max(30).describe("1-30 entries, in order."),
    notify:z.boolean().default(true).describe("Send one aggregate push to other members."),
    skip_existing:z.boolean().optional().describe("Skip matching pending titles (default true for name/kind-selected shopping or checklist lists)."),
    operation_id:z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional().describe("Stable retry key; identical keyless batches dedupe per UTC day.")
   })
  },async({list_id,list_name,list_kind,items,notify,skip_existing,operation_id})=>{
   try{
    const actor=allow("lists:write");
    // Explicit IDs retain legacy behavior; natural list selectors skip pending duplicates by default.
    const list=list_id&&!list_name&&!list_kind?{id:list_id,kind:undefined}:await perform(service.resolveList(actor,{list_id,list_name,list_kind}));
    const skip=skip_existing??(!list_id&&list.kind!=="wishes");
    const day=new Date().toISOString().slice(0,10);
    const key=operation_id?"client:"+operation_id:"auto:"+await hash(JSON.stringify(skip?[actor.id,list.id,items,day,"skip_existing"]:[actor.id,list.id,items,day]));
    const value=await perform(service.createItemsBatch(actor,list.id,items.map(item=>({...item,notify})),key,skip));
    let report:{status:string;accepted:number;attempted:number;failed:number;delivered:boolean;detail?:string};
    if(value.replayed||!notify||!value.items.length){
     report={status:value.replayed?"skipped_replay":"skipped",accepted:0,attempted:0,failed:0,delivered:false};
    }else{
     try{report=await push.addedItems(actor,value.list,value.items,true);}
     catch{report={status:"delivery_failed",accepted:0,attempted:0,failed:1,delivered:false};}
    }
    return linked({ok:true,status:value.replayed?"replayed":"created",added:value.replayed?0:value.items.length,
     count:value.items.length,skipped:items.length-value.items.length,list_id:list.id,items:value.items.map(item=>({id:item.id,title:item.title,emoji:item.emoji,priority:item.priority,dueDate:item.due_date})),
     push:report},items.length===1&&value.items[0]?{item:value.items[0].id}:{list:list.id});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("search_items",{
   description:"Find items across accessible lists, optionally by title/note substring, list ID or kind. Pending only by default; returns compact summaries and cursor.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({
    list_id:mcpUuid.optional(),list_kind:z.enum(["wishes","shopping","checklist"]).optional(),
    query:z.string().trim().min(1).max(180).optional(),
    status:z.enum(["pending","completed","all"]).default("pending"),
    include_archived:z.boolean().default(false),
    limit:z.number().int().min(1).max(50).default(20),cursor:mcpUuid.optional()
   }).strict()
  },async(input)=>{
   try{return output(await searchItems(db,allow("lists:read"),input));}catch(cause){return error(cause);}
  });

  mcp.registerTool("get_item",{
   description:"Read one item's Markdown, OpenUI and screenshot metadata by ID.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({item_id:mcpUuid}).strict()
  },async({item_id})=>{
   try{return linked(await readItem(db,allow("lists:read"),item_id),{item:item_id});}catch(cause){return error(cause);}
  });

  mcp.registerTool("update_items",{
   description:"Apply the same patch to 1–30 items atomically, including completion/uncompletion. For individual rich edits use update_item.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({
    item_ids:z.array(mcpUuid).min(1).max(30),
    changes:mcpItemPatch.omit({rich:true})
   }).strict()
  },async({item_ids,changes})=>{
   try{return bulk(await mutateItems(db,allow("lists:write"),item_ids,{type:"update",changes}));}catch(cause){return error(cause);}
  });

  mcp.registerTool("delete_items",{
   description:"Permanently delete 1–30 specified items atomically.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({item_ids:z.array(mcpUuid).min(1).max(30)}).strict()
  },async({item_ids})=>{
   try{return bulk(await mutateItems(db,allow("lists:write"),item_ids,{type:"delete"}));}catch(cause){return error(cause);}
  });

  mcp.registerTool("move_items",{
   description:"Move 1–30 items to a writable list of the same kind, atomically. Items with attachments cannot move between owners.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:listSelector.extend({item_ids:z.array(mcpUuid).min(1).max(30)}).strict()
  },async({item_ids,list_id,list_name,list_kind})=>{
   try{
    const actor=allow("lists:write");
    const dest=await perform(service.resolveList(actor,{list_id,list_name,list_kind}));
    return bulk(await mutateItems(db,actor,item_ids,{type:"move",destination:dest.id}));
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("update_item",{
   description:"Patch one item. rich sets OpenUI; note converts to Markdown; rich:null clears rich content. For common bulk edits use update_items.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({item_id:mcpUuid.describe("Item ID from search_items or get_list."),
    changes:mcpItemPatch.describe("Only requested fields.")})
  },async({item_id,changes})=>{
   try{return linked(await perform(service.updateItem(allow("lists:write"),item_id,changes)),{item:item_id});}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("set_item_pin",{
   description:"Pin or unpin a pending wish (maximum three per list).",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({item_id:mcpUuid,pinned:z.boolean()})
  },async({item_id,pinned})=>{
   try{return linked(await Effect.runPromise(service.setItemPin(allow("lists:write"),item_id,pinned)),{item:item_id});}
   catch(cause){return error(cause);}
  });
  mcp.registerTool("list_notes",{
   description:"Discover note partners, IDs and revisions. Set compact:true for bounded summaries (recommended); omission retains legacy full content.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({compact:z.boolean().optional(),limit:z.number().int().min(1).max(50).default(20),cursor:mcpUuid.optional()})
  },async({compact,limit,cursor})=>{
   try{
    const actor=allow("lists:read");
    return output(compact||cursor?await noteSummaries(db,actor,limit,cursor):await perform(service.notesFeed(actor)));
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("get_note",{
   description:"Read a single accessible shared or list note with Markdown, OpenUI, revision and screenshot metadata.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({note_id:mcpUuid}).strict()
  },async({note_id})=>{
   try{return linked(await readNote(db,allow("lists:read"),note_id),{note:note_id});}catch(cause){return error(cause);}
  });

  mcp.registerTool("add_screenshot",{
   description:"Attach a private JPEG or WebP to an editable item or note. Up to 300 KiB, 2048 px per side. Reuse attachment_id on retry.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({
    target:z.enum(["item","note"]),target_id:mcpUuid,
    attachment_id:mcpUuid.optional().describe("Fresh client UUID for safe retries. Generated if omitted."),
    mime_type:z.enum(["image/jpeg","image/webp"]),
    data:z.string().min(1).max(4*Math.ceil(MAX_IMAGE_BYTES/3),"Image exceeds 300 KiB.").describe("Standard padded base64 only, without URL or data prefix.")
   }).strict()
  },async({target,target_id,attachment_id=uuid(),mime_type,data})=>{
   try{
    const actor=allow("lists:write");
    const bytes=Buffer.from(data,"base64");
    if(bytes.toString("base64")!==data)throw Error("Expected standard padded base64 image data.");
    const image={bytes,contentType:mime_type,...validateImage(bytes,mime_type)};
    return linked(target==="item"
     ?await perform(service.createAttachment(actor,target_id,attachment_id,image))
     :await perform(service.createNoteAttachment(actor,target_id,attachment_id,image)),{[target]:target_id});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("get_screenshot",{
   description:"Read one private MCP image using an attachment ID from get_item or get_note.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({target:z.enum(["item","note"]),attachment_id:mcpUuid}).strict()
  },async({target,attachment_id})=>{
   try{
    const actor=allow("lists:read");
    const image=target==="item"
     ?await perform(service.readAttachment(actor,attachment_id))
     :await perform(service.readNoteAttachment(actor,attachment_id));
    return {content:[{type:"image",mimeType:image.content_type,data:Buffer.from(image.bytes).toString("base64")}]};
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("create_shared_note",{
   description:"Create a Markdown or OpenUI note shared with a person from list_notes.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({
    partner_id:mcpUuid.describe("Exact person ID returned by list_notes.people for the specified recipient; NEVER guess."),
    note:agentNote
   }).strict()
  },async({partner_id,note})=>{
   try{return savedNote(await perform(service.createPairedNote(allow("lists:write"),partner_id,note)));}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("add_sticky_note",{
   description:"Create a LIST-SCOPED Markdown or OpenUI note.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({list_id:mcpUuid.describe("Authorized list ID from list_lists."),note:agentNote})
  },async({list_id,note})=>{
   try{return savedNote(await perform(service.createNote(allow("lists:write"),list_id,note)));}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("edit_sticky_note",{
   description:"Patch a shared or list note using its current revision. body converts rich to Markdown; rich:null clears layout.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({note_id:mcpUuid.describe("Note ID from list_notes."),changes:noteRestPatch.describe("Changed fields and current revision from list_notes or get_note.")}).strict()
  },async({note_id,changes})=>{
   try{return savedNote(await perform(service.updateNote(allow("lists:write"),note_id,changes)));}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("delete_note",{
   description:"Permanently delete a shared or list note using its current revision.",
   annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({note_id:mcpUuid,expected_revision:z.number().int().min(1)}).strict()
  },async({note_id,expected_revision})=>{
   try{return linked(await perform(service.deleteNote(allow("lists:write"),note_id,expected_revision)),{view:"notes"});}catch(cause){return error(cause);}
  });

  mcp.registerTool("list_notification_recipients",{
   description:"Discover allowed private-message recipients.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({})
  },async()=>{
   try{return output(await perform(notifications.recipients(allow("notifications:send"))));}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("send_notification",{
   description:"Send a private Inbox message to an allowed recipient. Reuse idempotency_key on retry; push acceptance is not delivery.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},
   inputSchema:z.object({
    recipient_username:notificationInput.shape.recipientUsername.describe("Known recipient username; discover if uncertain."),
    title:notificationInput.shape.title.describe("Short, user-specified heading, max 120 chars."),
    message:notificationInput.shape.message.describe("Actual message body, max 2000 chars, no fabricated content."),
    icon:notificationInput.shape.icon,
    icon_image:notificationInput.shape.iconImage.describe("Required only with custom. Square JPEG/WebP up to 128px and 24 KiB, plain base64."),
    image:notificationInput.shape.image.describe("One private JPEG or WebP, up to 300 KiB, standard padded base64 without a data prefix."),
    redirect_url:notificationInput.shape.redirectUrl.describe("Optional internal /route or absolute HTTPS URL; no javascript:, data:, http: or scheme-relative URLs."),
    idempotency_key:notificationInput.shape.idempotencyKey.describe("Optional stable unique ID for retries (8-128 ASCII safe chars). Reuse same key on timeout; change it to intentionally send again.")
   }).strict()
  },async({recipient_username,title,message,icon,icon_image,image,redirect_url,idempotency_key})=>{
   try{
    const actor=allow("notifications:send");
    const input={recipientUsername:recipient_username,title,message,icon,iconImage:icon_image,image,redirectUrl:redirect_url,idempotencyKey:idempotency_key};
    const saved=await perform(notifications.send(actor,input));
    let pushStatus:{status:string;accepted:number;attempted:number;failed:number;delivered:boolean;detail?:string};
    if(!saved.created)pushStatus={status:"skipped_replay",accepted:0,attempted:0,failed:0,delivered:false};
    else try{pushStatus=pushReport(await push.users([saved.notification.recipient_id],messagePayload(actor,saved.notification)));}catch{pushStatus={status:"delivery_failed",accepted:0,attempted:0,failed:1,delivered:false};}
    return output({ok:true,saved:true,created:saved.created,id:saved.notification.id,recipient:recipient_username,push:pushStatus});
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("list_notifications",{
   description:"Read your private Inbox, newest first, with pagination.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({
    limit:z.number().int().min(1).max(50).default(20).describe("Page size, 1-50."),
    cursor:mcpUuid.optional().describe("Use previous response's nextCursor to fetch older messages.")
   })
  },async({limit,cursor})=>{
   try{return output(await perform(notifications.inbox(allow("notifications:read"),limit,cursor)));}
   catch(cause){return error(cause);}
  });

  mcp.registerTool("get_notification",{
   description:"Read one private Inbox notification and its attached image, if present.",
   annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({notification_id:mcpUuid}).strict()
  },async({notification_id})=>{
   try{
    const actor=allow("notifications:read");
    const notification=await perform(notifications.detail(actor,notification_id));
    const {content}=linked(notification,{notification:notification_id});
    if(!notification.image_type)return {content};
    const image=await perform(notifications.image(actor,notification_id));
    return {content:[...content,{type:"image" as const,mimeType:image.contentType,data:Buffer.from(image.bytes).toString("base64")}]};
   }catch(cause){return error(cause);}
  });

  mcp.registerTool("mark_notification_read",{
   description:"Mark your own Inbox message read.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
   inputSchema:z.object({notification_id:mcpUuid.describe("ID from list_notifications.")})
  },async({notification_id})=>{
   try{return linked(await perform(notifications.markRead(allow("notifications:read"),notification_id)),{notification:notification_id});}
   catch(cause){return error(cause);}
  });
  mcp.registerTool("create_shared_rich_note",{
   description:"Create an OpenUI note shared with a person. Use verified direct HTTPS image links only.",
   annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
   inputSchema:z.object({
    partner_id:mcpUuid,
    note:z.object({
     title:z.string().trim().min(1).max(120).describe("Short note title"),
     color:noteInput.shape.color,
     rich:richNoteBlocks.describe("Ordered OpenUI components making up the note, including real images")
    }).strict()
   }).strict()
  },async({partner_id,note})=>{
   try{return savedNote(await perform(service.createPairedNote(allow("lists:write"),partner_id,
    noteInput.parse({...note,body:""}))));}
   catch(cause){return error(cause);}
  });
  return mcp;
 });
 return async(request:Request):Promise<Response>=>{
  const raw=request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const identity=raw?await oauthIdentity(db,raw,request):undefined;
  if(!identity||!raw){
   return new Response(JSON.stringify({error:"unauthorized"}),{
    status:401,headers:{
     "Content-Type":"application/json",
     "WWW-Authenticate":`Bearer resource_metadata="${new URL("/.well-known/oauth-protected-resource",request.url).href}", scope="lists:read lists:write notifications:read notifications:send"`,
     "Cache-Control":"no-store"
    }
   });
  }
  const origin=request.headers.get("Origin");
  const appOrigin=new URL(request.url).origin;
  const acceptedOrigins=[appOrigin,"https://chatgpt.com","https://chat.openai.com"];
  if(origin&&!acceptedOrigins.includes(origin))return new Response("Forbidden origin",{status:403});
  if(!["POST","GET","DELETE"].includes(request.method))return new Response(null,{status:405});
  // The verified identity is request-local; no second token lookup or shared mutable auth state.
  return createHandler(identity,appOrigin).fetch(request,{authInfo:{
   token:raw,clientId:identity.client_id,scopes:identity.scope.split(" "),
   expiresAt:Math.floor(Date.parse(identity.expires_at)/1000),
   resource:new URL(oauthResource(request))
  }});
 };
}
