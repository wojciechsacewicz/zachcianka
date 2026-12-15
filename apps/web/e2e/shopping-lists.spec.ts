import { expect, test, type Page } from "@playwright/test";

let account=0;
async function register(page:Page,prefix:string) {
 const name=prefix+Date.now().toString(36)+(account++);
 await page.route("**/api/auth/register",route=>route.continue({headers:{...route.request().headers(),"cf-connecting-ip":"198.18.4."+(account+1)}}));
 await page.goto("/login");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await page.locator("input[autocomplete=nickname]").fill("List Tester");
 await page.locator("input[autocomplete=username]").fill(name);
 await page.locator("input[type=password]").fill("TestAccount2026!");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Wishes",exact:true})).toBeVisible({timeout:30_000});
 return name;
}

test("mobile list headers, shared creation and immediate animated checklist response",async({browser})=>{
 const ownerContext=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
 const guestContext=await browser.newContext({viewport:{width:390,height:844},locale:"en-US"});
 const owner=await ownerContext.newPage();
 const guest=await guestContext.newPage();
 try{
  const guestName=await register(guest,"listguest");
  await register(owner,"listowner");
  await owner.getByRole("tab").filter({hasText:"Lists"}).click();
  const header=owner.locator(".section-heading").first();
  const add=owner.getByRole("button",{name:"New list"});
  const bell=header.getByRole("button",{name:"Notifications"});
  await expect(add).toBeVisible();
  await expect(bell).toBeVisible();
  const target=await add.boundingBox();
  expect(target?.width).toBeGreaterThanOrEqual(44);
  expect(target?.height).toBeGreaterThanOrEqual(44);
  expect(target?.y).toBeGreaterThan(700);

  await add.click();
  const dialog=owner.locator(".sheet-dialog");
  await dialog.getByPlaceholder("Weekend groceries").fill("Weekend groceries");
  await dialog.locator(".list-share-option input[type=checkbox]").check();
  await expect(dialog.getByPlaceholder("@username")).toBeVisible();
  await dialog.getByPlaceholder("@username").fill(guestName);
  await expect(dialog.getByRole("combobox",{name:"Access"})).toHaveText("Can edit");
  const createRequest=owner.waitForRequest(request=>request.method()==="POST"&&request.url().endsWith("/api/lists"));
  await dialog.getByRole("button",{name:"Create and invite"}).click();
  expect((await createRequest).postDataJSON().shareWith.username).toBe(guestName);
  await expect(owner.getByRole("heading",{name:/Weekend groceries/})).toBeVisible();
  await owner.goBack();
  await expect(owner.locator(".overview-list").filter({hasText:"Weekend groceries"})).toBeVisible();
  await owner.goForward();
  await expect(owner.getByRole("heading",{name:/Weekend groceries/})).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole("region",{name:"Invitation"})).toBeVisible();
  await guest.getByRole("button",{name:"Accept"}).click();
  await guest.getByRole("tab").filter({hasText:"Lists"}).click();
  await expect(guest.locator(".overview-list").filter({hasText:"Weekend groceries"})).toBeVisible();

  await expect(owner.locator(".list-back-mobile")).toBeVisible();
  await expect(owner.locator(".list-detail-heading .inbox-access-button")).toBeVisible();
  const backColor=await owner.locator(".list-back-mobile").evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(backColor).not.toBe("rgba(0, 0, 0, 0)");
  await expect(owner.getByRole("button",{name:"Add",exact:true})).toBeInViewport();
  await expect(owner.getByRole("button",{name:"People"})).toBeInViewport();
  await owner.screenshot({path:"test-results/shopping-lists-detail.png",fullPage:true});

  const origin=new URL(owner.url()).origin;
  const dashboard=await owner.request.get(origin+"/api/dashboard");
  const list=(await dashboard.json()).lists.find((entry:{name:string})=>entry.name==="Weekend groceries");
  for(const title of ["Milk","Eggs","Bread"]){
   const response=await owner.request.post(origin+`/api/lists/${list.id}/items`,{headers:{Origin:origin},data:{title,emoji:"🛒"}});
   expect(response.status()).toBe(201);
  }
  await owner.goto("/?list="+list.id);
  const milk=owner.getByRole("checkbox",{name:/Milk/});
  await expect(milk).toBeVisible();
  await expect(owner.getByText("3 to do")).toBeVisible();
  let patchComplete=false;
  await owner.route("**/api/items/*",async route=>{
   if(route.request().method()!=="PATCH")return route.continue();
   await new Promise(resolve=>setTimeout(resolve,900));
   await route.continue();
   patchComplete=true;
  });
  await milk.click();
  await expect(milk).toHaveAttribute("aria-checked","true",{timeout:450});
  await expect(owner.getByText("2 to do")).toBeVisible({timeout:450});
  expect(patchComplete).toBe(false);
  await expect(owner.getByRole("button",{name:/Done 1/})).toBeVisible({timeout:5000});
  const order=await owner.locator(".checklist-row").allTextContents();
  expect(order.at(-1)).toContain("Milk");
  const toggle=owner.getByRole("button",{name:/Done 1/});
  await toggle.click();
  await expect(milk).toHaveCount(0);
  await toggle.click();
  await expect(milk).toBeVisible();
  await owner.screenshot({path:"test-results/shopping-lists-completed.png",fullPage:true});
 }finally{
  await ownerContext.close();await guestContext.close();
 }
});

test("failed checklist update rolls back; reduced motion still completes reorder",async({page})=>{
 await register(page,"listretry");
 const origin=new URL(page.url()).origin;
 const response=await page.request.post(origin+"/api/lists",{headers:{Origin:origin},data:{name:"Recovery list",kind:"shopping",emoji:"🛒"}});
 expect(response.status()).toBe(201);
 const list=(await response.json()).list;
 const item=await page.request.post(origin+`/api/lists/${list.id}/items`,{headers:{Origin:origin},data:{title:"Recover",emoji:"🛒"}});
 expect(item.status()).toBe(201);
 await page.goto("/?list="+list.id);
 const checkbox=page.getByRole("checkbox",{name:/Recover/});
 await expect(checkbox).toBeVisible();
 await page.route("**/api/items/*",async route=>{
  if(route.request().method()==="PATCH"){await new Promise(resolve=>setTimeout(resolve,400));return route.fulfill({status:500,contentType:"application/json",body:JSON.stringify({message:"Test failure",error:"test_failure"})});}
  return route.continue();
 });
 await checkbox.click();
 await expect(checkbox).toHaveAttribute("aria-checked","true",{timeout:300});
 await expect(page.getByRole("status").filter({hasText:"Test failure"})).toBeVisible();
 await expect(checkbox).toHaveAttribute("aria-checked","false");
 await page.unroute("**/api/items/*");
 await page.emulateMedia({reducedMotion:"reduce"});
 await checkbox.click();
 await expect(checkbox).toHaveAttribute("aria-checked","true");
 await expect(page.getByRole("button",{name:/Done 1/})).toBeVisible();
 await page.getByRole("button",{name:/Done 1/}).click();
 await expect(checkbox).toHaveCount(0);
});
