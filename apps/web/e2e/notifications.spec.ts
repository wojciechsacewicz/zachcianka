import { test, expect, type Page } from "@playwright/test";

async function register(page:Page,username:string){
 const origin=new URL(page.url()==="about:blank"?`http://127.0.0.1:${process.env.ZACHCIANKA_E2E_PORT??3217}`:page.url()).origin;
 await page.route("**/api/auth/register",route=>route.continue({
  headers:{...route.request().headers(),"cf-connecting-ip":username.startsWith("notifya")?"198.18.1.111":"198.18.1.112"}
 }));
 await page.goto(origin+"/login");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await page.locator("input[autocomplete=nickname]").fill(username);
 await page.locator("input[autocomplete=username]").fill(username);
 await page.locator("input[type=password]").fill("TestAccount2026!");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Wishes",exact:true})).toBeVisible({timeout:30_000});
}

test("mobile Inbox: share, compose, unread, private detail and push click-through",async({page,browser})=>{
 const origin=`http://127.0.0.1:${process.env.ZACHCIANKA_E2E_PORT??3217}`,suffix=Date.now().toString(36).slice(-6);
 const alice="notifya"+suffix,bob="notifyb"+suffix;
 const bobContext=await browser.newContext({baseURL:origin,viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale:"en-US"});
 const other=await bobContext.newPage();
 try{
  await register(page,alice);
  await register(other,bob);
  const dashboard=await (await page.request.get(origin+"/api/dashboard")).json() as {lists:{id:string}[]};
  const listId=dashboard.lists[0]!.id;
  const invite=await page.request.post(origin+`/api/lists/${listId}/invite`,{
   data:{username:bob,role:"editor"},headers:{Origin:origin}});
  expect(invite.status()).toBe(201);
  const recipientDashboard=await (await other.request.get(origin+"/api/dashboard")).json() as {invitations:{id:string}[]};
  expect(recipientDashboard.invitations).toHaveLength(1);
  const accept=await other.request.post(origin+`/api/invitations/${recipientDashboard.invitations[0]!.id}/accept`,{
   data:{},headers:{Origin:origin}});
  expect(accept.status()).toBe(200);
  await page.getByRole("button",{name:"Notifications",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Notifications",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"New message"}).click();
  await expect(page.getByRole("combobox",{name:"Recipient"})).toBeVisible();
  await page.getByRole("button",{name:"Photo and link"}).click();
  // iOS focuses controls under 16px by zooming the viewport. Keep native pinch/accessibility zoom enabled.
  const focusControls=await page.locator(".inbox-compose input, .inbox-compose textarea, .inbox-compose select")
   .evaluateAll(nodes=>nodes.map(node=>Number.parseFloat(getComputedStyle(node).fontSize)));
  expect(focusControls.length).toBeGreaterThanOrEqual(3);
  expect(focusControls.every(size=>size>=16)).toBe(true);
  const viewportMeta=await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewportMeta).not.toMatch(/user-scalable=no|maximum-scale=1/i);
  await page.getByRole("combobox",{name:"Recipient"}).click();
  await page.getByRole("option",{name:new RegExp(bob)}).click();
  await page.getByRole("textbox",{name:"Title"}).fill("Weekend plans");
  await page.getByRole("textbox",{name:"Message"}).fill("Check the itinerary before we leave.");
  await page.getByRole("textbox",{name:"Link when opened (optional)"}).fill("https://example.com/target");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await expect(page.getByText("Saved to recipient's inbox")).toBeVisible();
  await other.reload();
  await expect(other.locator(".inbox-badge")).toHaveText("1");
  await other.getByRole("button",{name:"Notifications",exact:true}).click();
  await expect(other.locator(".inbox-row").filter({hasText:"Weekend plans"})).toBeVisible();
  await other.locator(".inbox-row").filter({hasText:"Weekend plans"}).click();
  await expect(other.getByRole("heading",{name:"Weekend plans"})).toBeVisible();
  await expect(other.getByText("Check the itinerary before we leave.")).toBeVisible();
  await expect(other.getByRole("link",{name:"Open link"})).toHaveAttribute("href","https://example.com/target");
  await expect(other.locator(".inbox-badge")).toHaveCount(0);
  const inbox=await (await other.request.get(origin+"/api/notifications")).json() as {
   notifications:{id:string;read_at:string|null}[];
  };
  expect(inbox.notifications[0]?.read_at).toBeTruthy();
  const id=inbox.notifications[0]!.id;
  await other.goto(origin+`/?notification=${id}&open=1`);
  await expect(other).toHaveURL(origin+"/?view=inbox");
  await expect(other.getByRole("heading",{name:"Weekend plans"})).toBeVisible();
  await expect(other.getByRole("link",{name:"Open link"})).toHaveAttribute("href","https://example.com/target");
  // Private Inbox is still inaccessible from a different signed-in account.
  const blocked=await page.request.get(origin+`/api/notifications/${id}`);
  expect(blocked.status()).toBe(404);
 }finally{await bobContext.close();}
});
