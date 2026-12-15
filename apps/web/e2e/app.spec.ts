import { jpeg } from "../../api/src/test-support/images";
import { test, expect, type Page } from "@playwright/test";

let registrationIndex=0;
async function register(page: Page, username: string, displayName: string) {
  await page.route("**/api/auth/register",route=>route.continue({headers:{...route.request().headers(),"cf-connecting-ip":`198.18.0.${++registrationIndex}`}}));
  await page.goto("/login");
  await page.getByRole("button", {name:"Create account",exact:true}).click();
  await page.locator("input[autocomplete=nickname]").fill(displayName);
  await page.locator("input[autocomplete=username]").fill(username);
  await page.locator("input[type=password]").fill("TestAccount2026!");
  await page.getByRole("button", {name:"Create account",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Wishes",exact:true})).toBeVisible({timeout:30_000});
}

const heic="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";

async function closeSheet(page: Page) {
  const dialog=page.getByRole("dialog");
  await dialog.getByRole("button",{name:"Close",exact:true}).click();
  await expect(dialog).not.toBeVisible();
}

async function openProfile(page: Page) {
  await page.getByRole("tab",{name:"Settings"}).click();
  await page.getByRole("button",{name:"Profile",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Profile",exact:true})).toBeVisible();
}

test("OpenUI wish description is rendered and preserved until explicit text conversion",async({page})=>{
 const suffix=Date.now().toString(36).slice(-6);
 await register(page,"openuia"+suffix,"OpenUI");
 const origin=new URL(page.url()).origin;
 const dashboard=await page.request.get(origin+"/api/dashboard");
 expect(dashboard.ok()).toBe(true);
 const wishList=(await dashboard.json()).lists.find((list:{kind:string})=>list.kind==="wishes");
 const created=await page.request.post(origin+`/api/lists/${wishList.id}/items`,{
  headers:{Origin:origin},data:{title:"OpenUI desk",emoji:"🪵",rich:[
   {type:"lead",text:"Solid maple cutting board"},
   {type:"card",title:"Wood",text:"Maple hardwood",url:"https://example.org/wood"},
   {type:"table",title:"Comparison",headers:["Wood","Texture"],rows:[["Maple","Fine"],["Oak","Coarse"]]},
   {type:"checklist",title:"Before buying",items:["Smooth edges","Food-safe finish"]}
  ]}
 });
 expect(created.status()).toBe(201);
 const item=(await created.json()).item;
 await page.reload();
 const row=page.locator(".wish-row").filter({hasText:"OpenUI desk"});
 await expect(row).toBeVisible();
 await row.click();
 let dialog=page.locator(".sheet-dialog");
 await expect(dialog.locator(".rich-note-card")).toContainText("Maple hardwood");
 await expect(dialog.locator(".rich-note-table-scroll table")).toBeVisible();
 const checkbox=dialog.getByRole("checkbox",{name:"Smooth edges"});
 await checkbox.check();await expect(checkbox).toBeChecked();
 await dialog.getByRole("button",{name:"Edit",exact:true}).click();
 dialog=page.locator(".sheet-dialog");
 await expect(dialog.getByText("OpenUI description")).toBeVisible();
 await dialog.getByPlaceholder("Kinder Bueno").fill("OpenUI desk renamed");
 await dialog.locator("button[type=submit]").click();
 await expect(page.locator(".wish-row").filter({hasText:"OpenUI desk renamed"})).toBeVisible();
 const afterEdit=await page.request.get(origin+`/api/lists/${wishList.id}`);
 const unchanged=(await afterEdit.json()).items.find((value:{id:string})=>value.id===item.id);
 expect(unchanged.rich_content).toBe(item.rich_content);
 await page.locator(".wish-row").filter({hasText:"OpenUI desk renamed"}).click();
 await page.locator(".sheet-dialog").getByRole("button",{name:"Edit",exact:true}).click();
 const convert=dialog.getByRole("button",{name:"Edit as text"});
 await convert.click();
 await expect(dialog.getByText("Saving replaces the OpenUI layout with text.")).toBeVisible();
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 await expect(dialog.getByText("OpenUI description")).toBeVisible();
 await convert.click();
 await page.locator(".sheet-dialog textarea").fill("A plain Markdown description");
 await page.locator(".sheet-dialog button[type=submit]").click();
 await expect(page.getByRole("dialog")).not.toBeVisible();
 const afterConvert=await page.request.get(origin+`/api/lists/${wishList.id}`);
 const plain=(await afterConvert.json()).items.find((value:{id:string})=>value.id===item.id);
 expect(plain.rich_content).toBeNull();
 expect(plain.note).toBe("A plain Markdown description");
});

test("mobile app: wishes, shopping checklist, sticky notes and settings", async ({page}) => {
  const suffix = Date.now().toString(36).slice(-6);
  await register(page,"smokea"+suffix,"Alice");

  await page.getByRole("navigation").getByRole("button",{name:"Add",exact:true}).click();
  await page.locator(".sheet-dialog input[placeholder='Kinder Bueno']").fill("Kinder Bueno");
  await page.locator(".sheet-dialog textarea").fill("Biała wersja");
  await page.locator(".sheet-dialog button[type=submit]").click();
  await expect(page.getByText("Kinder Bueno")).toBeVisible();
  await page.getByText("Kinder Bueno").click();
  await page.getByRole("button",{name:"Edit",exact:true}).click();
  await expect(page.locator(".sheet-dialog")).toBeVisible();
  await page.locator(".sheet-dialog input[placeholder='Kinder Bueno']").fill("Bransoletka");
  await page.locator(".sheet-dialog button[type=submit]").click();
  await expect(page.getByText("Bransoletka")).toBeVisible();

  await page.getByRole("tab").filter({hasText:"Lists"}).click();
  await page.getByRole("button",{name:"New list",exact:true}).click();
  await page.locator(".sheet-dialog input[placeholder='Weekend groceries']").fill("Zakupy");
  await page.locator(".sheet-dialog button[type=submit]").click();
  await expect(page.getByRole("heading",{name:/Zakupy/})).toBeVisible();
  await page.getByRole("navigation").getByRole("button",{name:"Add",exact:true}).click();
  await page.locator(".sheet-dialog input[placeholder='Milk']").fill("Milk");
  await page.locator(".sheet-dialog button[type=submit]").click();
  await expect(page.getByRole("checkbox",{name:/Milk/})).toBeVisible();
  const firstToggle=page.waitForResponse(response=>response.request().method()==="PATCH" && /\/api\/items\/[^/]+$/.test(response.url()));
  const checkbox=page.getByRole("checkbox",{name:/Milk/});
  await checkbox.click();
  expect((await firstToggle).ok()).toBe(true);
  await expect(checkbox).toBeChecked();
  await expect(page.getByText("0 to do")).toBeVisible();
  const secondToggle=page.waitForResponse(response=>response.request().method()==="PATCH" && /\/api\/items\/[^/]+$/.test(response.url()));
  await checkbox.click();
  expect((await secondToggle).ok()).toBe(true);
  await expect(checkbox).not.toBeChecked();
  await expect(page.getByText("1 to do")).toBeVisible();

  await page.getByRole("tab").filter({hasText:"Notes"}).click();
  await page.getByRole("navigation").getByRole("button",{name:"Add",exact:true}).click();
  await page.getByPlaceholder("A little reminder").fill("Obiad");
  await page.locator(".sheet-dialog textarea").fill("**Makaron** i pomidory");
  await page.locator(".sheet-dialog button[type=submit]").click();
  await expect(page.getByText("Obiad")).toBeVisible();
  await page.locator(".sticky").filter({hasText:"Obiad"}).click();
  await expect(page.locator(".sticky-expanded")).toBeVisible();
  await expect(page.locator(".sticky-expanded strong")).toContainText("Makaron");
  await closeSheet(page);

  await page.getByRole("tab").filter({hasText:"Settings"}).click();
  await expect(page.getByRole("heading",{name:"Settings"})).toBeVisible();
  await page.getByRole("radio",{name:"Dark"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode","dark");
  await page.getByRole("radio",{name:"Polski"}).click();
  await expect(page.getByRole("heading",{name:"Ustawienia"})).toBeVisible();
  await page.getByRole("button",{name:"Wyloguj się"}).click();
  await expect(page.getByRole("heading",{name:"Sign in"})).toBeVisible();
});

test("an iPhone HEIC photo is decoded on the device and uploaded as a light WebP", async ({page}) => {
  await register(page,"heic"+Date.now().toString(36).slice(-6),"Heic");
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await page.locator(".sheet-dialog input[placeholder='Kinder Bueno']").fill("Holiday photo");
  await page.locator('.sheet-dialog input[type="file"]:not([capture])').setInputFiles({name:"IMG_0001.HEIC",mimeType:"",buffer:Buffer.from(heic,"base64")});
  await expect(page.getByRole("img",{name:"Wish photo"})).toBeVisible();
  const upload=page.waitForRequest(request=>request.url().endsWith("/attachments")&&request.method()==="POST");
  await page.locator(".sheet-dialog button[type=submit]").click();
  const request=await upload;
  expect(request.headers()["content-type"]).toBe("image/webp");
  expect(request.postDataBuffer()!.byteLength).toBeLessThan(160*1024);
  expect((await request.response())!.status()).toBe(201);
});

test("two independent accounts can invite and accept shared lists", async ({browser}) => {
  const suffix=Date.now().toString(36).slice(-6);
  const ownerCtx=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
  const guestCtx=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
  const owner=await ownerCtx.newPage();
  const guest=await guestCtx.newPage();
  try {
    await Promise.all([register(owner,"owner"+suffix,"Owner"),register(guest,"guest"+suffix,"Guest")]);
    await owner.getByRole("button",{name:"Add",exact:true}).click();
    await owner.locator(".sheet-dialog input[placeholder='Kinder Bueno']").fill("Wspólna zachcianka");
    await owner.locator('.sheet-dialog input[type="file"]:not([capture])').setInputFiles({name:"wish.jpg",mimeType:"image/jpeg",buffer:Buffer.from(jpeg)});
    await expect(owner.getByRole("img",{name:"Wish photo"})).toBeVisible();
    await owner.locator(".sheet-dialog button[type=submit]").click();
    await owner.getByRole("button",{name:"People"}).click();
    await owner.getByPlaceholder("@username").fill("guest"+suffix);
    await expect(owner.locator(".sheet-dialog").getByRole("combobox",{name:"Access"})).toHaveText("Can fulfill");
    await owner.locator(".sheet-dialog button[type=submit]").click();
    await expect(owner.getByRole("status")).toContainText("Invitation sent to @guest"+suffix);
    await closeSheet(owner);
    await guest.reload();
    await expect(guest.getByRole("region",{name:"Invitation"})).toBeVisible();
    await guest.getByRole("button",{name:"Accept"}).click();
    await expect(guest.getByRole("button",{name:/🔖 Owner/})).toBeVisible();
    await guest.getByRole("button",{name:/🔖 Owner/}).click();
    await expect(guest.getByText("Wspólna zachcianka")).toBeVisible();
    await guest.getByText("Wspólna zachcianka").click();
    const photo=guest.getByRole("img",{name:"Wish photo"});await expect(photo).toBeVisible();
    await expect.poll(()=>photo.evaluate(element=>element instanceof HTMLImageElement&&element.naturalWidth>0)).toBe(true);
    await expect(guest.locator(".sheet-dialog").getByRole("button",{name:"Edit",exact:true})).toHaveCount(0);
    await expect(guest.locator('.sheet-dialog input[type="file"]')).toHaveCount(0);
    await guest.locator(".sheet-dialog").getByRole("button",{name:"Mark as fulfilled"}).click();
    await expect(guest.locator(".sheet-dialog")).toHaveCount(0);
    await guest.getByRole("radio",{name:"Fulfilled",exact:true}).click();
    await guest.locator(".wish-row").filter({hasText:"Wspólna zachcianka"}).click();
    await guest.locator(".sheet-dialog").getByRole("button",{name:"Undo fulfillment"}).click();
    await expect(guest.locator(".sheet-dialog")).toHaveCount(0);

    await owner.reload();
    await owner.getByRole("button",{name:"People"}).click();
    const role=owner.getByRole("combobox",{name:"Access for Guest"});
    await expect(role).toHaveText("Can fulfill");
    await role.click();
    await owner.getByRole("option",{name:"View only"}).click();
    await expect(role).toHaveText("View only");
    await guest.reload();
    await guest.locator(".wish-row").filter({hasText:"Wspólna zachcianka"}).click();
    await expect(guest.getByRole("dialog",{name:"Wspólna zachcianka"})).toBeVisible();
    await expect(guest.locator(".sheet-dialog").getByRole("button",{name:"Mark as fulfilled"})).toHaveCount(0);
    await role.click();
    await owner.getByRole("option",{name:"Can fulfill"}).click();
    await expect(role).toHaveText("Can fulfill");
    await guest.reload();
    await guest.locator(".wish-row").filter({hasText:"Wspólna zachcianka"}).click();
    await expect(guest.locator(".sheet-dialog").getByRole("button",{name:"Mark as fulfilled"})).toBeVisible();
  } finally {
    await Promise.all([ownerCtx.close(),guestCtx.close()]);
  }
});


test("shared Sticky Notes sync and rename across two mobile accounts",async({browser})=>{
 test.setTimeout(90_000);
 const suffix=Date.now().toString(36).slice(-6);
 const one=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
 const two=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
 const alice=await one.newPage(),bob=await two.newPage();
 try{
  await register(alice,"notesa"+suffix,"Alice");
  await register(bob,"notesb"+suffix,"Bob");
  // Existing notes stay in their original list; an accepted invite grants read access.
  await alice.getByRole("tab",{name:"Notes",exact:true}).click();
  await alice.getByRole("button",{name:"Add",exact:true}).click();
  await alice.getByPlaceholder("A little reminder").fill("Older sticky");
  await alice.locator(".sheet-dialog textarea").fill("Legacy content");
  await alice.locator(".sheet-dialog button[type=submit]").click();
  await expect(alice.locator(".sticky").filter({hasText:"Older sticky"})).toBeVisible();
  await alice.locator(".sticky").filter({hasText:"Older sticky"}).click();
  await alice.getByRole("button",{name:"Rename",exact:true}).click();
  await alice.locator(".sticky-edit input").fill("Older sticky renamed");
  await alice.locator(".sticky-edit button").filter({hasText:"Save"}).click();
  await expect(alice.getByRole("dialog",{name:"Older sticky renamed"})).toBeVisible();
  await expect(alice.getByRole("button",{name:"Rename",exact:true})).toBeVisible();
  await expect(alice.locator(".sticky-content")).toContainText("Legacy content");
  // The owner can immediately rename again without waiting for another poll.
  await alice.getByRole("button",{name:"Rename",exact:true}).click();
  await alice.locator(".sticky-edit input").fill("Older sticky");
  await alice.locator(".sticky-edit button").filter({hasText:"Save"}).click();
  await expect(alice.locator(".sticky-content")).toContainText("Legacy content");
  await closeSheet(alice);
  await alice.getByRole("tab").filter({hasText:"Wishes"}).click();
  await alice.getByRole("button",{name:"People"}).click();
  await alice.getByPlaceholder("@username").fill("notesb"+suffix);
  await alice.locator(".sheet-dialog button[type=submit]").click();
  await expect(alice.getByRole("status")).toContainText("Invitation sent to @notesb"+suffix);
  await closeSheet(alice);
  await bob.reload();
  await bob.getByRole("button",{name:"Accept"}).click();
  await alice.getByRole("tab",{name:"Notes",exact:true}).click();
  await bob.getByRole("tab",{name:"Notes",exact:true}).click();
  const filter=bob.getByRole("combobox",{name:"Filter notes"});
  await expect(filter).toHaveText("All notes");
  await filter.click();
  await expect(bob.getByRole("option",{name:"🔖 Moje zachcianki · Bob",exact:true})).toBeVisible();
  await bob.getByRole("option",{name:"🔖 Moje zachcianki · Alice",exact:true}).click();
  await expect(filter).toHaveText("🔖 Moje zachcianki · Alice");
  await expect(bob.locator(".sticky").filter({hasText:"Older sticky"})).toBeVisible();
  await bob.locator(".sticky").filter({hasText:"Older sticky"}).click();
  await expect(bob.getByRole("dialog")).toContainText("Legacy content");
  await expect(bob.getByRole("button",{name:"Rename"})).toHaveCount(0);
  await closeSheet(bob);
  await filter.click();
  await bob.getByRole("option",{name:"Alice",exact:true}).click();
  await expect(filter).toHaveText("Alice");
  await expect(bob.getByText("Older sticky",{exact:true})).toHaveCount(0);
  await bob.getByRole("button",{name:"Add",exact:true}).click();
  await expect(bob.getByRole("combobox",{name:"List or person"})).toHaveText("Alice");
  await bob.getByPlaceholder("A little reminder").fill("From Bob");
  await bob.locator(".sheet-dialog textarea").fill("Shared body survives title edits");
  await bob.locator(".sheet-dialog button[type=submit]").click();
  await expect(bob.locator(".sticky").filter({hasText:"From Bob"})).toBeVisible();
  await expect(alice.locator(".sticky").filter({hasText:"From Bob"})).toBeVisible({timeout:22_000});
  await alice.locator(".sticky").filter({hasText:"From Bob"}).click();
  await alice.getByRole("button",{name:"Rename"}).click();
  await alice.locator(".sticky-edit input").fill("Renamed by Alice");
  await alice.locator(".sticky-edit button").filter({hasText:"Save"}).click();
  await expect(alice.locator(".sticky-content")).toContainText("Shared body survives title edits");
  await closeSheet(alice);
  await expect(bob.locator(".sticky").filter({hasText:"Renamed by Alice"})).toBeVisible({timeout:22_000});
  await bob.locator(".sticky").filter({hasText:"Renamed by Alice"}).click();
  await expect(bob.locator(".sticky-content")).toContainText("Shared body survives title edits");
  await bob.screenshot({path:test.info().outputPath("paired-sticky-notes.png")});
  await bob.getByRole("button",{name:"Rename",exact:true}).click();
  await bob.locator(".sticky-edit input").fill("  ");
  await bob.locator(".sticky-edit button").filter({hasText:"Save"}).click();
  await expect(bob.locator(".sticky-edit [role=alert]")).toContainText("cannot be empty");
  await bob.locator(".sticky-edit button").filter({hasText:"Cancel"}).click();
  await expect(bob.locator(".sticky-content")).toContainText("Shared body survives title edits");
  await closeSheet(bob);
  // Serve a real JPEG at the note's public HTTPS URL, testing loaded pixels rather than only <img src>.
  for(const page of [alice,bob])await page.route("https://images.example.org/ciabatta.jpg",route=>
   route.fulfill({status:200,contentType:"image/jpeg",body:Buffer.from(jpeg)}));
  const richResult=await alice.evaluate(async()=>{
   const feed=await fetch("/api/notes").then(response=>response.json()) as {people:{id:string;displayName:string}[]};
   const partnerId=feed.people.find(person=>person.displayName==="Bob")?.id;
   if(!partnerId)return {status:0,detail:"No partner available"};
   const response=await fetch("/api/notes",{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({partnerId,title:"Ciabatta OpenUI",color:"yellow",rich:[
     {type:"lead",text:"Crispy Italian toast",meta:"15 minutes · 2 servings"},
     {type:"image",url:"https://images.example.org/ciabatta.jpg",alt:"Ciabatta on a plate"},
     {type:"ingredients",items:["Ciabatta","Mozzarella","Cherry tomatoes"]},
     {type:"steps",items:["Toast ciabatta","Top with tomatoes"]},
     {type:"tip",text:"Finish with olive oil."}
    ]})
   });
   return {status:response.status,detail:response.ok?"":await response.text()};
  });
  expect(richResult).toEqual({status:201,detail:""});
  await expect(bob.locator(".sticky").filter({hasText:"Ciabatta OpenUI"})).toBeVisible({timeout:22_000});
  await bob.locator(".sticky").filter({hasText:"Ciabatta OpenUI"}).click();
  await expect(bob.locator(".rich-note-ingredients")).toContainText("Mozzarella");
  await expect(bob.locator(".rich-note-steps")).toContainText("Toast ciabatta");
  await expect(bob.locator(".rich-note-image img")).toHaveCount(0);
  await bob.getByRole("button",{name:/Show image from images\.example\.org/}).click();
  await expect(bob.locator(".rich-note-image img")).toHaveAttribute("src","https://images.example.org/ciabatta.jpg");
  await expect.poll(()=>bob.locator(".rich-note-image img").evaluate(element=>
   element instanceof HTMLImageElement&&element.naturalWidth>0)).toBe(true);
  const ingredient=bob.getByRole("checkbox",{name:"Mozzarella"});
  await ingredient.check();
  await expect(ingredient).toBeChecked();
  await closeSheet(bob);
  await expect(alice.locator(".sticky").filter({hasText:"Ciabatta OpenUI"})).toBeVisible({timeout:22_000});
 }finally{await one.close();await two.close();}
});


test("New Wish remembers deliberate Notify setting, survives reload and rolls back failed persistence",async({page,browser})=>{
 const suffix=Date.now().toString(36).slice(-6),username="notify"+suffix;
 await register(page,username,"Notification User");
 const open=async()=>{await page.getByRole("tab").filter({hasText:"Wishes"}).click();await page.getByRole("button",{name:"Add",exact:true}).click();};
 const choice=()=>page.locator(".sheet-dialog").getByRole("checkbox",{name:"Notify list members"});
 await open();
 await expect(choice()).not.toBeChecked();
 let response=page.waitForResponse(r=>r.url().endsWith("/api/settings")&&r.request().method()==="PATCH");
 await choice().check();
 expect((await response).status()).toBe(200);
 await closeSheet(page);
 await page.reload();
 await open();
 await expect(choice()).toBeChecked();
 await page.locator(".sheet-dialog input[placeholder='Kinder Bueno']").fill("Remember ON");
 const notifyRequest=page.waitForRequest(r=>r.url().endsWith("/items")&&r.method()==="POST");
 await page.locator(".sheet-dialog button[type=submit]").click();
 expect((await notifyRequest).postDataJSON().notify).toBe(true);
 const secondDevice=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
 const other=await secondDevice.newPage();
 try{
  await other.goto("/login");
  await other.locator("input[autocomplete=username]").fill(username);
  await other.locator("input[type=password]").fill("TestAccount2026!");
  await other.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(other.getByRole("heading",{name:"Wishes",exact:true})).toBeVisible();
  await other.getByRole("button",{name:"Add",exact:true}).click();
  await expect(other.getByRole("checkbox",{name:"Notify list members"})).toBeChecked();
  // Deliberate OFF on another device propagates without changing iOS push permissions.
  response=other.waitForResponse(r=>r.url().endsWith("/api/settings")&&r.request().method()==="PATCH");
  await other.getByRole("checkbox",{name:"Notify list members"}).uncheck();
  expect((await response).status()).toBe(200);
  await closeSheet(other);
  await page.reload();
  await open();
  await expect(choice()).not.toBeChecked();
  await closeSheet(page);
  // An unsuccessful PATCH must revert the switch and explain the failed save.
  await page.route("**/api/settings",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"offline",message:"offline"})}));
  await open();
  await choice().click();
  await expect(choice()).not.toBeChecked();
  await expect(page.locator(".sheet-dialog [role=alert]")).toContainText("Could not save your notification choice");
 }finally{await secondDevice.close();}
});

for (const viewport of [{width:1280,height:720},{width:390,height:844}]) {
  test(`navigation stays available at ${viewport.width}px`, async ({page})=>{
    await page.setViewportSize(viewport);
    await register(page,`nav${viewport.width}${Date.now().toString(36).slice(-6)}`,"Alice");
    const nav=page.getByRole("navigation",{name:"Zachcianka"});
    await expect(nav.getByRole("tab")).toHaveCount(4);
    await nav.getByRole("tab",{name:"Settings",exact:true}).click();
    await expect(page.locator(".settings-view")).toHaveCSS("animation-name","none");
    const top=(await nav.boundingBox())!.y;
    const main=page.getByRole("main");
    await main.evaluate(element=>{
      const spacer=document.createElement("div");
      spacer.style.height="1800px";
      element.appendChild(spacer);
      element.scrollTop=element.scrollHeight;
    });
    await expect.poll(()=>main.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
    expect((await nav.boundingBox())!.y).toBeCloseTo(top,0);
    await page.emulateMedia({reducedMotion:"reduce"});
    await nav.getByRole("tab",{name:"Wishes",exact:true}).click();
    await expect(main.getByRole("heading",{name:"Wishes"})).toBeInViewport();
    await expect(main).toHaveCSS("animation-name","none");
  });
}

test("desktop sort is keyboard accessible and accent buttons keep AA contrast",async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 await register(page,"contrast"+Date.now().toString(36).slice(-6),"Alice");
 const sort=page.getByRole("combobox",{name:"Sort"});
 await expect(sort).toBeEnabled();
 await sort.press("ArrowDown");
 await expect(page.getByRole("option",{name:"Newest first"})).toBeVisible();
 await page.keyboard.press("Escape");
 await expect(sort).toBeFocused();

 const origin=new URL(page.url()).origin;
 for(const {theme,accent} of [
  {theme:"light",accent:"#ffffff"}, {theme:"light",accent:"#000000"},
  {theme:"dark",accent:"#ffffff"}, {theme:"dark",accent:"#000000"},
 ]){
  const response=await page.request.patch(origin+"/api/settings",{headers:{Origin:origin},data:{theme,accent}});
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode",theme);
  const ratio=await page.getByRole("button",{name:"Add",exact:true}).evaluate(button=>{
   const style=getComputedStyle(button);
   const canvas=document.createElement("canvas");
   canvas.width=canvas.height=1;
   const context=canvas.getContext("2d")!;
   function luminance(color:string){
    context.clearRect(0,0,1,1);
    context.fillStyle=color;
    context.fillRect(0,0,1,1);
    const [red=0,green=0,blue=0]=Array.from(context.getImageData(0,0,1,1).data.slice(0,3),channel=>{
     const value=channel/255;
     return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
    });
    return red*.2126+green*.7152+blue*.0722;
   }
   const foreground=luminance(style.color),background=luminance(style.backgroundColor);
   return (Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
 }
});

test("emoji wheel supports keyboard, confirmed custom entries and opt-in notifications",async({page})=>{
  await register(page,"emoji"+Date.now().toString(36).slice(-6),"Alice");
  await page.getByRole("button",{name:"Add",exact:true}).click();
  const dialog=page.locator(".sheet-dialog"),trigger=dialog.locator(".emoji-trigger");
  const title=dialog.getByPlaceholder("Kinder Bueno"),save=dialog.locator("button[type=submit]");
  await expect(trigger).toHaveText("🔖");
  await expect(dialog.getByRole("checkbox",{name:"Notify list members"})).not.toBeChecked();
  await title.fill("Custom family");
  await trigger.click();
  await expect(dialog.locator(".emoji-sector")).toHaveCount(8);
  await expect(dialog.getByRole("button",{name:"Heart",exact:true})).toBeFocused();
  for(let step=0;step<8;step++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(()=>!!document.activeElement?.closest('.composer-fields,.item-title-row,.share-fields'))).toBe(false);
  }
  await dialog.locator(".date-trigger").evaluate(el=>{if(el instanceof HTMLElement)el.focus();});
  await expect(dialog.locator(".date-trigger")).not.toBeFocused();
  await dialog.getByRole("button",{name:"Heart",exact:true}).focus();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("button",{name:"Chocolate",exact:true})).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveText("🍫");
  await expect(trigger).toBeFocused();
  await dialog.locator("textarea").fill("Keep my draft note");
  await trigger.click();
  await dialog.locator(".emoji-wheel-center").click();
  await expect(trigger).toHaveText("🍫");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(title).toHaveValue("Custom family");
  await expect(dialog.locator("textarea")).toHaveValue("Keep my draft note");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole("button",{name:"Close",exact:true}).focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(title).toHaveValue("Custom family");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole("button",{name:"Custom emoji",exact:true}).click();
  const custom=dialog.getByRole("textbox",{name:"Custom emoji",exact:true});
  await custom.fill("words");
  await dialog.getByRole("button",{name:"Use emoji"}).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter one valid emoji.");
  await expect(dialog).toBeVisible();
  await custom.fill("😀😀");
  await dialog.getByRole("button",{name:"Use emoji"}).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter one valid emoji.");
  await custom.fill("👨‍👩‍👧‍👦");
  await dialog.locator("form").evaluate(form=>{if(form instanceof HTMLFormElement)form.requestSubmit();});
  await expect(dialog.getByRole("alert")).toContainText("Confirm your emoji");
  await expect(trigger).toHaveText("🍫");
  await dialog.getByRole("button",{name:"Use emoji"}).click();
  await expect(trigger).toHaveText("👨‍👩‍👧‍👦");
  const silent=page.waitForRequest(req=>req.url().endsWith("/items")&&req.method()==="POST");
  await save.click();
  expect((await silent).postDataJSON().notify).toBe(false);
  await expect(page.locator(".wish-row").filter({hasText:"Custom family"})).toContainText("👨‍👩‍👧‍👦");
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await title.fill("Opt-in");
  await dialog.getByRole("checkbox",{name:"Notify list members"}).check();
  const notified=page.waitForRequest(req=>req.url().endsWith("/items")&&req.method()==="POST");
  await save.click();
  expect((await notified).postDataJSON().notify).toBe(true);
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await expect(dialog.getByRole("checkbox",{name:"Notify list members"})).toBeChecked();
  const preferenceOff=page.waitForResponse(response=>response.url().endsWith("/api/settings")&&response.request().method()==="PATCH");
  await dialog.getByRole("checkbox",{name:"Notify list members"}).uncheck();
  expect((await preferenceOff).status()).toBe(200);
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.getByRole("tab").filter({hasText:"Lists"}).click();
  await page.getByRole("button",{name:"New list",exact:true}).click();
  await dialog.getByRole("radio",{name:/Checklist/}).click();
  await expect(trigger).toHaveText("✅");
  await dialog.getByRole("textbox",{name:"Title"}).fill("Checklist emojis");
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(dialog.getByRole("textbox",{name:"Title"})).toHaveValue("Checklist emojis");
  await trigger.click();
  await dialog.getByRole("button",{name:"Check mark",exact:true}).click();
  await dialog.getByRole("textbox",{name:"Title"}).fill("Checklist emojis");
  await save.click();
  await expect(page.getByRole("heading",{name:/Checklist emojis/})).toContainText("✅");
});

test("phone tabs fit safe areas, compact widths and enlarged text", async ({page})=>{
  const cdp=await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride",{insets:{top:62,bottom:34,left:0,right:0}});
  await register(page,"geometry"+Date.now().toString(36).slice(-6),"Alice");
  const bar=page.getByRole("tablist",{name:"Zachcianka"});
  await bar.getByRole("tab",{name:"Settings"}).click();
  await page.getByRole("radio",{name:"Polski",exact:true}).click();
  await expect(bar.getByRole("tab",{name:"Ustawienia"})).toHaveCount(1);
  for(const width of [320,390,402,768]){
    await page.setViewportSize({width,height:874});
    for(const size of [16,24]){
      await page.evaluate(size=>document.documentElement.style.fontSize=`${size}px`,size);
      await expect.poll(()=>bar.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        const tabs=[...el.querySelectorAll('[role="tab"]')].map(tab=>tab.getBoundingClientRect());
        return tabs.length===4&&rect.left>=0&&rect.right<=innerWidth&&
          rect.bottom<=innerHeight-12&&tabs.every(tab=>tab.width>=44&&tab.left>=rect.left&&tab.right<=rect.right);
      })).toBe(true);
    }
  }
});

test("glass lens commits a drag and cancels without changing the tab", async ({page})=>{
  await register(page,"gesture"+Date.now().toString(36).slice(-6),"Alice");
  const nav=page.getByRole("tablist",{name:"Zachcianka"});
  const first=nav.getByRole("tab",{name:"Wishes"}),last=nav.getByRole("tab",{name:"Settings"});
  const center=async(tab:typeof first)=>tab.evaluate(element=>{
    const box=element.getBoundingClientRect();
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  });
  const start=await center(first),end=await center(last);
  const cdp=await page.context().newCDPSession(page);
  function touch(type:"touchStart"|"touchMove"|"touchEnd"|"touchCancel",point=start){
    return cdp.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"||type==="touchCancel"?[]:[{...point,id:0}]});
  }
  await touch("touchStart");
  await touch("touchMove",{x:start.x+20,y:start.y});
  await touch("touchMove",end);
  await expect(first).toHaveAttribute("aria-selected","true");
  await touch("touchEnd");
  await expect(last).toHaveAttribute("aria-selected","true");
  await expect(page.getByRole("heading",{name:"Settings",exact:true})).toBeVisible();
  const settings=await center(last);
  await touch("touchStart",settings);
  await touch("touchMove",{x:settings.x-20,y:settings.y});
  await touch("touchMove",await center(first));
  await touch("touchCancel");
  await expect(last).toHaveAttribute("aria-selected","true");
  await first.focus();
  await first.press("End");
  await expect(last).toBeFocused();
});

test("wish fulfillment persists and Profile counts refresh without resetting completion on edits",async({page})=>{
 await register(page,"profile"+Date.now().toString(36).slice(-6),"Alice");
 const dialog=page.locator(".sheet-dialog");
 await page.getByRole("button",{name:"Add",exact:true}).click();
 await dialog.getByPlaceholder("Kinder Bueno").fill("A retained wish");
 const created=page.waitForRequest(request=>request.method()==="POST"&&request.url().endsWith("/items"));
 await dialog.locator("button[type=submit]").click();
 expect((await created).postDataJSON()).not.toHaveProperty("completed");
 const row=page.locator(".wish-row").filter({hasText:"A retained wish"});
 await row.click();
 await dialog.getByRole("button",{name:"Edit",exact:true}).click();
 await dialog.getByRole("checkbox",{name:"Fulfilled",exact:true}).check();
 await dialog.getByRole("button",{name:"Save",exact:true}).click();
 await expect(page.getByRole("radio",{name:"Fulfilled",exact:true})).toBeChecked();
 await expect(row).toHaveClass(/fulfilled/);
 await expect(row).toContainText("Fulfilled");
 await page.getByRole("radio",{name:"Pending",exact:true}).click();
 await expect(row).toHaveCount(0);
 await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();
 await row.click();
 await dialog.getByRole("button",{name:"Edit",exact:true}).click();
 const edited=page.waitForRequest(request=>request.method()==="PATCH"&&request.url().includes("/api/items/"));
 await dialog.getByPlaceholder("Kinder Bueno").fill("A fulfilled wish edited");
 await dialog.getByRole("button",{name:"Save",exact:true}).click();
 expect((await edited).postDataJSON()).not.toHaveProperty("completed");
 await openProfile(page);
 await expect(page.locator('[data-stat="total"]')).toHaveText("1");
 await expect(page.locator('[data-stat="addedThisMonth"]')).toHaveText("1");
 await expect(page.locator('[data-stat="completed"]')).toHaveText("1");
 await expect(page.locator('[data-stat="pending"]')).toHaveText("0");
 await page.reload();
 await page.getByRole("tab").filter({hasText:"Wishes"}).click();
 await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();
 const changedRow=page.locator(".wish-row").filter({hasText:"A fulfilled wish edited"});
 await expect(changedRow).toHaveClass(/fulfilled/);
 await changedRow.click();
 await dialog.getByRole("button",{name:"Edit",exact:true}).click();
 await dialog.getByRole("checkbox",{name:"Fulfilled",exact:true}).uncheck();
 await dialog.getByRole("button",{name:"Save",exact:true}).click();
 await expect(page.getByRole("radio",{name:"Pending",exact:true})).toBeChecked();
 await expect(changedRow).toBeVisible();
 await expect(changedRow).not.toHaveClass(/fulfilled/);
 await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();
 await expect(changedRow).toHaveCount(0);
 await openProfile(page);
 await expect(page.locator('[data-stat="completed"]')).toHaveText("0");
 await expect(page.locator('[data-stat="pending"]')).toHaveText("1");
});

test("sheets travel from the bottom, keep emoji geometry, bounce and dismiss only after exit",async({page})=>{
 await page.setViewportSize({width:402,height:874});
 await register(page,"sheet"+Date.now().toString(36).slice(-6),"Alice");
 const add=page.getByRole("button",{name:"Add",exact:true}),dialog=page.locator(".sheet-dialog");
 const main=page.locator("main");
 await main.evaluate(element=>{
  const spacer=document.createElement("div");
  spacer.id="sheet-scroll-fixture";
  spacer.style.height="2500px";
  element.appendChild(spacer);
  element.scrollTop=100;
 });
 const backgroundY=await main.evaluate(element=>element.scrollTop);
 expect(backgroundY).toBeGreaterThan(0);
 await add.click();
 await expect(dialog).toBeVisible();
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 await page.mouse.move(8,8);await page.mouse.wheel(0,500);await page.waitForTimeout(150);
 expect(await main.evaluate(element=>element.scrollTop)).toBe(backgroundY);
 const before=await dialog.evaluate(element=>({height:element.getBoundingClientRect().height,scroll:element.querySelector('.sheet-body')?.scrollHeight}));
 await dialog.getByRole("button",{name:/Choose emoji:/}).click();
 const presets=await dialog.evaluate(element=>({height:element.getBoundingClientRect().height,scroll:element.querySelector('.sheet-body')?.scrollHeight}));
 expect(presets).toEqual(before);
 await dialog.getByRole("button",{name:"Custom emoji",exact:true}).click();
 expect(await dialog.evaluate(element=>element.getBoundingClientRect().height)).toBe(before.height);
 await page.keyboard.press("Escape");
 await expect(dialog).toBeVisible();
 const handle=dialog.locator(".sheet-handle");
 const cdp=await page.context().newCDPSession(page);
 async function gesture(distance:number,cancel=false){
  const box=await handle.boundingBox();if(!box)throw new Error("Sheet grabber must be visible");
  const points={x:box.x+box.width/2,y:box.y+box.height/2,id:0};
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[points]});
  await page.waitForTimeout(35);
  await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{...points,y:points.y+distance}]});
  await page.waitForTimeout(140);
  await cdp.send("Input.dispatchTouchEvent",{type:cancel?"touchCancel":"touchEnd",touchPoints:[]});
 }
 await gesture(30);
 await expect(dialog).toBeVisible();
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 await gesture(160,true);
 await expect(dialog).toBeVisible();
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 await gesture(160);
 await expect(dialog).toBeVisible();
 await expect(dialog).not.toBeVisible();
 await expect(add).toBeFocused();
 await page.evaluate(()=>document.getElementById("sheet-scroll-fixture")?.remove());
 await add.click();
 await dialog.evaluate(element=>{for(const animation of element.getAnimations()){animation.currentTime=50;animation.pause();}});
 const sheetOpening=await dialog.evaluate(element=>({travel:new DOMMatrix(getComputedStyle(element).transform).m42,height:element.clientHeight}));
 expect(sheetOpening.travel).toBeGreaterThan(sheetOpening.height*.1);
 // The intermediate entrance frame was asserted above. Complete the intentionally
 // paused entrance before dispatching a touch gesture on the sheet handle.
 await dialog.evaluate(element=>{for(const animation of element.getAnimations())animation.finish();});
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 await gesture(20);
 await expect(dialog).toBeVisible();
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 await page.keyboard.press("Escape");
 await expect(dialog).not.toBeVisible();
 await page.emulateMedia({reducedMotion:"reduce"});
 await add.click();
 await expect(dialog).toBeVisible();
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 await handle.focus();
 await page.keyboard.press("Enter");
 await expect(dialog).not.toBeVisible();
});

test("sticky note tab remount keeps its original rotation on every animation frame",async({page})=>{
 await register(page,"rotation"+Date.now().toString(36).slice(-6),"Alice");
 await page.getByRole("tab").filter({hasText:"Notes"}).click();
 const dialog=page.locator(".sheet-dialog");
 let noteTitle="";
 for(let attempt=0;attempt<10;attempt++){
  noteTitle=`Still paper ${attempt}`;
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await dialog.getByPlaceholder("A little reminder").fill(noteTitle);
  await dialog.locator("textarea").fill("A Markdown draft **kept**");
  const response=page.waitForResponse(response=>response.request().method()==="POST"&&response.url().endsWith("/notes"));
  await dialog.getByRole("button",{name:"Add",exact:true}).click();
  const created=await (await response).json();
  await expect(dialog).not.toBeVisible();
  if(created.note.rotation!==0)break;
 }
 const note=page.locator(".sticky").filter({hasText:noteTitle});
 await expect(note).toBeVisible();
 const rotation=await note.evaluate(element=>{
  const matrix=new DOMMatrix(getComputedStyle(element).transform);
  return Math.atan2(matrix.b,matrix.a)*180/Math.PI;
 });
 await page.getByRole("tab").filter({hasText:"Lists"}).click();
 expect(Math.abs(rotation)).toBeGreaterThan(.5);
 const angles=await page.evaluate(async title=>{
  const result:number[]=[];
  const notes=[...document.querySelectorAll('[role=tab]')].find(element=>element.textContent?.includes('Notes'));
  if(!(notes instanceof HTMLButtonElement))throw new Error("Notes tab missing");
  notes.click();
  for(let frame=0;frame<35;frame++){
   await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
   const element=[...document.querySelectorAll('.sticky')].find(note=>note.querySelector('h3')?.textContent===title);
   if(element){const matrix=new DOMMatrix(getComputedStyle(element).transform);result.push(Math.atan2(matrix.b,matrix.a)*180/Math.PI);}
  }
  return result;
 },noteTitle);
 expect(angles.length).toBeGreaterThan(25);
 for(const angle of angles)expect(angle).toBeCloseTo(rotation,2);
 await note.click();
 await expect(page.locator(".sticky-expanded")).toContainText("A Markdown draft kept");
 await page.keyboard.press("Escape");
 await expect(page.locator(".sticky-expanded")).not.toBeVisible();
});

test("wish actions hide fulfillment reversibly and phone images persist across a failed upload retry",async({page})=>{
 await register(page,"images"+Date.now().toString(36).slice(-6),"Alice");
 const dialog=page.locator(".sheet-dialog");
 const image=await page.evaluate(()=>{const canvas=document.createElement("canvas");canvas.width=2400;canvas.height=1800;const context=canvas.getContext("2d");if(!context)throw new Error("Missing canvas");context.fillStyle="#bb9653";context.fillRect(0,0,canvas.width,canvas.height);context.fillStyle="#4d3b36";context.fillRect(200,200,1800,1000);return canvas.toDataURL("image/png").split(",")[1];});
 if(!image)throw new Error("Missing image");
 let attempts=0;
 await page.route("**/api/items/*/attachments",route=>{attempts++;if(attempts===1)return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"upload_unavailable",message:"Temporary upload error"})});return route.continue();});
 let itemWrites=0;page.on("request",request=>{if(request.method()==="POST"&&/\/api\/lists\/[^/]+\/items$/.test(request.url()))itemWrites++;});
 await page.getByRole("button",{name:"Add",exact:true}).click();
 await dialog.getByPlaceholder("Kinder Bueno").fill("Wish with screenshot");
 await dialog.locator('input[type="file"]:not([capture])').setInputFiles({name:"screenshot.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
 await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
 const upload=page.waitForRequest(request=>request.method()==="POST"&&request.url().endsWith("/attachments"));
 await dialog.locator("button[type=submit]").click();
 const request=await upload;
 expect(request.headers()["content-type"]).toMatch(/^image\/(jpeg|webp)$/);expect(request.postDataBuffer()?.length).toBeLessThanOrEqual(307200);
 await expect(dialog.getByRole("alert")).toContainText("Your wish is saved");
 await page.screenshot({path:test.info().outputPath("wish-images-retry.png")});
 await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
 await dialog.getByRole("button",{name:"Try again",exact:true}).click();
 await expect(dialog).toHaveCount(0);expect(itemWrites).toBe(1);
 const row=page.locator(".wish-row").filter({hasText:"Wish with screenshot"});
 await row.click();await dialog.getByRole("button",{name:"Edit",exact:true}).click();
 const photo=dialog.getByRole("img",{name:"Wish photo"});await expect(photo).toBeVisible();
 await photo.scrollIntoViewIfNeeded();await expect(photo).toBeInViewport();await dialog.evaluate(async element=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);await Promise.all(element.getAnimations().map(animation=>animation.finished));});
 await photo.scrollIntoViewIfNeeded();
 await page.screenshot({path:test.info().outputPath("wish-images-editor.png")});
 await expect.poll(()=>photo.evaluate(element=>element instanceof HTMLImageElement&&element.complete&&element.naturalWidth>0)).toBe(true);
 expect(await photo.evaluate(element=>element instanceof HTMLImageElement?Math.max(element.naturalWidth,element.naturalHeight):0)).toBeLessThanOrEqual(1600);
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
 await row.click();await expect(dialog.getByRole("button",{name:"Mark as fulfilled",exact:true})).toBeInViewport();await dialog.evaluate(async element=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);await Promise.all(element.getAnimations().map(animation=>animation.finished));});await page.screenshot({path:test.info().outputPath("wish-images-actions.png")});await dialog.getByRole("button",{name:"Mark as fulfilled",exact:true}).click();
 await expect(row).toHaveCount(0);await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();await expect(row).toBeVisible();
 await page.reload();await expect(row).toHaveCount(0);await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();
 await row.click();await dialog.getByRole("button",{name:"Undo fulfillment",exact:true}).click();await expect(row).toHaveCount(0);
 await page.getByRole("radio",{name:"Pending",exact:true}).click();await expect(row).toBeVisible();
 await row.click();await dialog.getByRole("button",{name:"Edit",exact:true}).click();await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
 await dialog.getByRole("button",{name:"Remove photo",exact:true}).click();await expect(dialog.getByRole("img",{name:"Wish photo"})).toHaveCount(0);
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
 await row.click();await dialog.getByRole("button",{name:"Edit",exact:true}).click();await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
 await dialog.getByRole("button",{name:"Remove photo",exact:true}).click();await dialog.getByRole("button",{name:"Save",exact:true}).click();await expect(dialog).toHaveCount(0);
 await row.click();await dialog.getByRole("button",{name:"Edit",exact:true}).click();await expect(dialog.getByRole("img",{name:"Wish photo"})).toHaveCount(0);
});

test("wish pin limit, sorted views and persisted preferences",async({page})=>{
 const suffix=Date.now().toString(36).slice(-6);
 await register(page,"pins"+suffix,"Pin Tester");
 const pinned=["Zebra","Pineapple","Apple"];
 const dialog=page.locator(".sheet-dialog");
 const row=(title:string)=>page.locator(".wishes-list .wish-row").filter({has:page.locator(".wish-info strong").getByText(title,{exact:true})});
 const origin=new URL(page.url()).origin;
 const dashboard=await page.request.get(origin+"/api/dashboard");
 expect(dashboard.ok()).toBe(true);
 const list=(await dashboard.json()).lists.find((entry:{kind:string})=>entry.kind==="wishes");
 for(const title of pinned){
  const created=await page.request.post(origin+"/api/lists/"+list.id+"/items",{
   headers:{Origin:origin},data:{title,emoji:"🔖"}
  });
  expect(created.status()).toBe(201);
 }
 await page.reload();
 await page.getByRole("navigation").getByRole("button",{name:"Add",exact:true}).click();
 await dialog.getByPlaceholder("Kinder Bueno").fill("Banana");
 await dialog.locator("button[type=submit]").click();
 await expect(dialog).toHaveCount(0);
 await expect(row("Banana")).toBeVisible();
 for(const title of pinned){
  await row(title).click();
  await dialog.getByRole("button",{name:"Pin",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(title).locator(".wish-pin-marker")).toHaveCount(1);
 }
 await row("Banana").click();
 await dialog.getByRole("button",{name:"Pin",exact:true}).click();
 await expect(dialog.getByRole("alert")).toContainText("up to 3 wishes");
 await expect(page.locator(".wish-pin-marker")).toHaveCount(3);
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
 await expect(dialog).toHaveCount(0);

 const select=page.getByRole("combobox",{name:"Sort"});
 await expect(select).toBeEnabled();
 await select.click();
 await page.getByRole("option",{name:"Alphabetical",exact:true}).click();
 await expect(select).toHaveText("Alphabetical");
 await expect(page.locator(".wish-row .wish-info strong")).toHaveText([...pinned,"Banana"]);
 await page.reload();
 await expect(select).toHaveText("Alphabetical");
 await expect(page.locator(".wish-pin-marker")).toHaveCount(3);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);

 await page.route("**/api/lists/*/sort",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"unavailable",message:"Sort unavailable"})}));
 await select.click();
 await page.getByRole("option",{name:"Priority",exact:true}).click();
 await expect(select).toHaveText("Alphabetical");
 await expect(page.getByRole("status")).toContainText("Sort unavailable");
 await page.unroute("**/api/lists/*/sort");

 await row("Zebra").click();
 await dialog.getByRole("button",{name:"Mark as fulfilled"}).click();
 await expect(dialog).toHaveCount(0);
 await expect(row("Zebra")).toHaveCount(0);
 await expect(page.locator(".wish-pin-marker")).toHaveCount(2);
 await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();
 await expect(row("Zebra")).toBeVisible();
 await expect(row("Zebra").locator(".wish-pin-marker")).toHaveCount(0);
 await select.click();
 await page.getByRole("option",{name:"Oldest first",exact:true}).click();
 await expect(select).toHaveText("Oldest first");
 await page.getByRole("radio",{name:"Pending",exact:true}).click();
 await expect(select).toHaveText("Alphabetical");
 await page.reload();
 await expect(select).toHaveText("Alphabetical");
 await page.getByRole("radio",{name:"Fulfilled",exact:true}).click();
 await expect(select).toHaveText("Oldest first");

 await row("Zebra").click();
 await dialog.getByRole("button",{name:"Undo fulfillment"}).click();
 await expect(dialog).toHaveCount(0);
 await page.getByRole("radio",{name:"Pending",exact:true}).click();
 await expect(row("Zebra")).toBeVisible();
 await expect(row("Zebra").locator(".wish-pin-marker")).toHaveCount(0);
});

test("wish fulfillment failure keeps the action available and reduced motion avoids travel",async({page})=>{
 await register(page,"failure"+Date.now().toString(36).slice(-6),"Alice");
 const dialog=page.getByRole("dialog");
 const row=(title:string)=>page.locator(".wish-row").filter({hasText:title});
 await page.getByRole("navigation").getByRole("button",{name:"Add",exact:true}).click();
 await dialog.getByPlaceholder("Kinder Bueno").fill("Banana");
 await dialog.locator("button[type=submit]").click();
 await expect(dialog).not.toBeVisible();
 await page.route(/\/api\/items\/[\w-]+$/,route=>route.request().method()==="PATCH"?
  route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"unavailable",message:"Save failed"})}):route.continue());
 await row("Banana").click();
 await dialog.getByRole("button",{name:"Mark as fulfilled"}).click();
 await expect(dialog.getByRole("alert")).toContainText("Save failed");
 await expect(dialog.getByRole("button",{name:"Mark as fulfilled"})).toBeEnabled();
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
 await expect(row("Banana")).toBeVisible();
 await page.unroute(/\/api\/items\/[\w-]+$/);

 await page.emulateMedia({reducedMotion:"reduce"});
 await page.getByRole("navigation").getByRole("button",{name:"Add",exact:true}).click();
 await dialog.getByPlaceholder("Kinder Bueno").fill("Reduced motion");
 await dialog.locator("button[type=submit]").click();
 await expect(dialog).toHaveCount(0);
 await expect(row("Reduced motion")).toHaveCSS("transform",/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
});

test("narrow layouts keep inbox actions tappable and wrap full list names",async({page})=>{
 await register(page,"layout"+Date.now().toString(36).slice(-6),"Layout Tester");
 const origin=new URL(page.url()).origin;
 const listName="Spożywcze/Kaufland i zakupy na cały następny weekend";
 const created=await page.request.post(origin+"/api/lists",{
  headers:{Origin:origin},data:{name:listName,kind:"shopping",emoji:"🛒"},
 });
 expect(created.status()).toBe(201);
 const {list}=await created.json();
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:750});
  await page.reload();
  await page.getByRole("button",{name:"Notifications",exact:true}).click();
  const actions=page.locator(".inbox-page .heading-actions");
  const compose=actions.getByRole("button",{name:"New message"}),back=actions.getByRole("button",{name:"Back to app"});
  await expect(compose).toBeVisible();
  await expect(back).toBeVisible();
  expect(await actions.evaluate(group=>{
   const buttons=Array.from(group.querySelectorAll("button"));
   return buttons.every(button=>{
    const {x,y,width,height}=button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(x+width/2,y+height/2));
   });
  })).toBe(true);
  await compose.click();
  await expect(page.locator(".inbox-compose")).toBeVisible();
  await back.click();
  await page.getByRole("tab",{name:"Lists",exact:true}).click();
  const listRow=page.getByRole("button",{name:new RegExp(listName)});
  await expect(listRow).toBeVisible();
  await expect(listRow.locator("strong")).toHaveCSS("white-space","normal");
  await listRow.click();
  const title=page.getByRole("heading",{name:listName});
  await expect(title).toBeVisible();
  const layout=await title.evaluate(heading=>{
   const name=heading.querySelector(".list-heading-name")!;
   const emoji=heading.querySelector(".list-heading-emoji")!;
   const line=document.createRange();
   line.selectNodeContents(name);
   const lines=[...line.getClientRects()].filter(rect=>rect.width>0);
   const firstLine=lines[0],lastLine=lines.at(-1);
   const storeName=name.querySelector("wbr")!.nextSibling!;
   line.setStart(storeName,0);
   line.setEnd(storeName,"Kaufland".length);
   return {
    wraps:!!firstLine&&!!lastLine&&firstLine.top<lastLine.top,
    storeNameIntact:line.getClientRects().length===1,
    emojiWithTitle:!!firstLine&&Math.abs(emoji.getBoundingClientRect().top-firstLine.top)<12,
    overflow:document.documentElement.scrollWidth>window.innerWidth+1,
   };
  });
  expect(layout).toEqual({wraps:true,storeNameIntact:true,emojiWithTitle:true,overflow:false});
 }
 await page.goto("/?list="+list.id);
 const glass=page.getByRole("tablist",{name:"Zachcianka"});
 const material=glass.locator(".lg-tab-bar-glass");
 await expect(material).not.toHaveCSS("backdrop-filter","none");
 await page.emulateMedia({contrast:"more"});
 await expect(material).toHaveCSS("backdrop-filter","none");
 await expect(glass).toHaveCSS("background-color",/^rgb\(/);
});

test("wish filter labels stay on one line without shifting when selected",async({page})=>{
 await register(page,"segments"+Date.now().toString(36).slice(-6),"Layout Tester");
 const origin=new URL(page.url()).origin;
 for(const [locale,groupLabel,pending,fulfilled] of [
  ["en","Wish status","Pending","Fulfilled"],
  ["pl","Status zachcianki","Czekające","Spełnione"],
 ]){
  const settings=await page.request.patch(origin+"/api/settings",{headers:{Origin:origin},data:{locale}});
  expect(settings.ok()).toBe(true);
  await page.reload();
  const group=page.getByRole("radiogroup",{name:groupLabel});
  const geometry=()=>group.getByRole("radio").evaluateAll(buttons=>buttons.map(button=>{
   const box=button.getBoundingClientRect();
   const range=document.createRange();
   range.selectNodeContents(button);
   const text=[...range.getClientRects()].filter(rect=>rect.width>0);
   return {
    x:box.x,y:box.y,width:box.width,height:box.height,
    fits:text.length===1&&text[0]!.left>=box.left&&text[0]!.right<=box.right&&box.right<=window.innerWidth,
   };
  }));
  for(const width of [320,421,900,1280]){
   await page.setViewportSize({width,height:780});
   const pendingButton=group.getByRole("radio",{name:pending,exact:true});
   const fulfilledButton=group.getByRole("radio",{name:fulfilled,exact:true});
   await pendingButton.click();
   await expect(pendingButton).toHaveAttribute("aria-checked","true");
   const before=await geometry();
   expect(before.map(button=>button.fits)).toEqual([true,true]);
   await fulfilledButton.click();
   await expect(fulfilledButton).toHaveAttribute("aria-checked","true");
   expect(await geometry()).toEqual(before);
  }
 }
});
