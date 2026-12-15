import { expect, test, type Page } from "@playwright/test";
import { jpeg } from "../../api/src/test-support/images";

let account=0;
async function register(page:Page){
 const username="iospolish"+Date.now().toString(36)+(account++);
 await page.route("**/api/auth/register",route=>route.continue({headers:{...route.request().headers(),"cf-connecting-ip":"198.18.1."+account}}));
 await page.goto("/login");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await page.locator("input[autocomplete=nickname]").fill("Mobile");
 await page.locator("input[autocomplete=username]").fill(username.slice(0,23));
 await page.locator("input[type=password]").fill("TestAccount2026!");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Wishes",exact:true})).toBeVisible({timeout:30_000});
}

test("quick add opens a note before the feed loads and keeps its draft", async ({ page }) => {
  await register(page);
  const feed = Promise.withResolvers<void>();
  const response = page.waitForResponse("**/api/notes");
  await page.route("**/api/notes", async route => {
    await feed.promise;
    await route.continue();
  });
  try {
    await page.getByRole("tab", { name: "Notes" }).tap();
    await page.locator(".dock-create").tap();
    const title = page.getByPlaceholder("A little reminder");
    await expect(title).toBeVisible({ timeout: 5000 });
    await title.fill("Weekend");
    feed.resolve();
    await response;
    await expect(title).toHaveValue("Weekend");
    await page.locator(".sheet-dialog button[type=submit]").tap();
    await expect(page.locator(".sticky").filter({ hasText: "Weekend" })).toBeVisible();
  } finally {
    feed.resolve();
  }
});

test("iOS compact widths keep four nav tabs, full sheet and readable fields",async({page})=>{
 await register(page);
 const nav=page.getByRole("tab");
 await expect(nav).toHaveCount(4);
 await expect(nav.nth(2)).toHaveText("Notes");
 for(const width of [320,375,430]){
  await page.setViewportSize({width,height:720});
  await expect.poll(()=>nav.evaluateAll(elements=>elements.every(el=>{
   const span=el.querySelector("span");
   return span && span.scrollWidth<=span.clientWidth+1 && el.getBoundingClientRect().width>=40;
  }))).toBe(true);
 }
 await nav.nth(2).click();
 await expect(page.getByRole("heading",{name:"Notes"})).toBeVisible();
 await nav.first().click();
 await page.getByRole("button",{name:"Add",exact:true}).click();
 const dialog=page.locator(".sheet-dialog");
 await expect(dialog).toBeVisible();
 await expect(dialog.locator(".date-trigger")).toBeVisible();
 await expect(dialog.locator("input[placeholder='Kinder Bueno']")).toHaveCSS("font-size","16px");
 await expect(dialog.locator("textarea")).toHaveCSS("font-size","16px");
 await expect(dialog.locator(".sheet-body")).toHaveCSS("scrollbar-width","none");
 for(const width of [320,375,430]){
  await page.setViewportSize({width,height:700});
  const bounds=await dialog.evaluate(el=>{
   const scroller=el.querySelector(".sheet-body")!;
   const submit=el.querySelector("button[type=submit]")!;
   const form=el.querySelector("form")!;
   return {
    pageOverflow:document.documentElement.scrollWidth-window.innerWidth,
    dialogOverflow:scroller.scrollWidth-scroller.clientWidth,
    formWidth:form.getBoundingClientRect().width,
    bodyWidth:scroller.getBoundingClientRect().width,
    submitWidth:submit.getBoundingClientRect().width
   };
  });
  expect(bounds.pageOverflow).toBeLessThanOrEqual(1);
  expect(bounds.dialogOverflow).toBeLessThanOrEqual(1);
  expect(bounds.formWidth).toBeLessThanOrEqual(bounds.bodyWidth+1);
  expect(bounds.submitWidth).toBeLessThanOrEqual(bounds.bodyWidth+1);
  await dialog.locator(".sheet-body").evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(dialog.locator("button[type=submit]")).toBeInViewport();
 }
 await page.setViewportSize({width:375,height:420});
 await dialog.locator(".date-trigger").click();
 expect(await dialog.locator(".date-panel").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 await dialog.getByRole("button",{name:"Cancel"}).click();
 const meta=await page.locator('meta[name="viewport"]').getAttribute("content");
 expect(meta).not.toMatch(/user-scalable=no|maximum-scale=1/i);
});

test.describe("date-only picker across timezones",()=>{
 test.use({timezoneId:"Pacific/Honolulu"});
 test("date select, cancel and backend null reset survive save and reload",async({page})=>{
  await register(page);
  const dialog=page.locator(".sheet-dialog");
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await dialog.getByPlaceholder("Kinder Bueno").fill("Calendar reset");
  const date=dialog.locator(".date-trigger");
  await date.click();
  const panel=dialog.locator(".date-panel");
  await expect(panel).toBeVisible();
  await panel.getByRole("button",{name:"Next month"}).click();
  const day=panel.locator(".date-day").nth(10);
  const selected=await day.getAttribute("data-day");
  expect(selected).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await day.click();
  await panel.getByRole("button",{name:"Apply"}).click();
  await expect(panel).toHaveCount(0);
  await date.click();
  await panel.getByRole("button",{name:"Next month"}).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(await date.textContent()).not.toContain("Choose date");
  const post=page.waitForRequest(request=>request.method()==="POST"&&/\/api\/lists\/[^/]+\/items$/.test(request.url()));
  await dialog.getByRole("button",{name:"Add",exact:true}).click();
  expect((await post).postDataJSON().dueDate).toBe(selected);
  const row=page.locator(".wish-row").filter({hasText:"Calendar reset"});
  await expect(row.locator("time")).toHaveAttribute("datetime",selected!);
  await row.click();
  await dialog.getByRole("button",{name:"Edit",exact:true}).click();
  const original=await date.textContent();
  await date.click();
  await expect(panel.locator(".date-day[data-selected]")).toHaveAttribute("data-day",selected!);
  await panel.locator(".date-day:not([data-selected])").first().click();
  await panel.getByRole("button",{name:"Cancel"}).click();
  expect(await date.textContent()).toBe(original);
  await date.click();
  await panel.getByRole("button",{name:"Clear date"}).click();
  await expect(date).toContainText("Choose date");
  const patch=page.waitForRequest(request=>request.method()==="PATCH"&&/\/api\/items\/[^/]+$/.test(request.url()));
  await dialog.getByRole("button",{name:"Save",exact:true}).click();
  expect((await patch).postDataJSON().dueDate).toBeNull();
  await expect(row.locator("time")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".wish-row").filter({hasText:"Calendar reset"}).locator("time")).toHaveCount(0);
 });
});

test("priority follows touch and keyboard with reduced motion",async({page})=>{
 await register(page);
 await page.getByRole("button",{name:"Add",exact:true}).click();
 const dialog=page.locator(".sheet-dialog");
 const slider=dialog.getByRole("slider");
 await slider.focus();
 await page.keyboard.press("End");
 await expect(slider).toHaveValue("3");
 await expect.poll(()=>dialog.evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
 const bounds=await dialog.locator(".priority-control").boundingBox();
 if(!bounds)throw new Error("Slider missing");
 await page.mouse.move(bounds.x+bounds.width-12,bounds.y+bounds.height/2);
 await page.mouse.down();
 await page.mouse.move(bounds.x+12,bounds.y+bounds.height/2,{steps:12});
 await page.mouse.up();
 await expect(slider).toHaveValue("1");
 await page.emulateMedia({reducedMotion:"reduce"});
 await slider.focus();await page.keyboard.press("ArrowRight");
 await expect(slider).toHaveValue("2");
 await expect(dialog.locator(".priority-knob")).toHaveCSS("transition-duration","0s");
 await dialog.getByPlaceholder("Kinder Bueno").fill("Slider wished");
 const post=page.waitForRequest(request=>request.method()==="POST"&&/\/api\/lists\/[^/]+\/items$/.test(request.url()));
 await dialog.getByRole("button",{name:"Add",exact:true}).click();
 expect((await post).postDataJSON().priority).toBe(2);
});

test("Clipboard API images and native paste fallback reuse photo upload",async({page})=>{
 await register(page);
 const dialog=page.locator(".sheet-dialog");
 await page.getByRole("button",{name:"Add",exact:true}).click();
 await dialog.getByPlaceholder("Kinder Bueno").fill("Pasted photo");
 const bytes=Array.from(jpeg);
 await page.evaluate(bytes=>{
  const raw=new Uint8Array(bytes);
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{read:async()=>[{types:["image/jpeg"],getType:async()=>new Blob([raw],{type:"image/jpeg"})}]}});
 },bytes);
 await dialog.getByRole("button",{name:"Paste photo"}).click();
 await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
 await dialog.getByRole("button",{name:"Remove photo"}).click();
 await expect(dialog.getByRole("img",{name:"Wish photo"})).toHaveCount(0);
 await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{}}));
 await dialog.getByRole("button",{name:"Paste photo"}).click();
 await expect(dialog.getByRole("alert")).toContainText("Could not read");
 const paste=dialog.getByRole("textbox",{name:"Touch and hold, then Paste"});
 await expect(paste).toBeVisible();
 await paste.evaluate((el,bytes)=>{
  const transfer=new DataTransfer();
  transfer.items.add(new File([new Uint8Array(bytes)],"photo.jpg",{type:"image/jpeg"}));
  el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:transfer,bubbles:true,cancelable:true}));
 },bytes);
 await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
 await expect(dialog.getByRole("alert")).toHaveCount(0);
 await dialog.getByRole("button",{name:"Add",exact:true}).click();
 const row=page.locator(".wish-row").filter({hasText:"Pasted photo"});
 await expect(row).toBeVisible();
 await row.click();
 await dialog.getByRole("button",{name:"Edit",exact:true}).click();
 await expect(dialog.getByRole("img",{name:"Wish photo"})).toBeVisible();
});

test("mobile tabs stay anchored, touch focus stays quiet and sheets release the keyboard inset", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await register(page);
  const dock = page.locator(".dock");
  const add = dock.getByRole("button");
  const bounds = await dock.boundingBox();
  for (const name of ["Lists", "Notes", "Settings", "Wishes"]) {
    const tab = page.getByRole("tab", { name, exact: true });
    await tab.tap();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(add).toBeVisible();
    expect(await dock.boundingBox()).toEqual(bounds);
    const plus = (await add.boundingBox())!;
    expect(plus.x + plus.width / 2).toBeCloseTo(201);
    expect(plus.y + plus.height).toBeLessThan(bounds!.y);
    if (name === "Settings") {
      const signOut = page.getByRole("button", { name: "Sign out", exact: true });
      await signOut.scrollIntoViewIfNeeded();
      await expect.poll(() => signOut.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(plus.y);
    }
  }

  await add.tap();
  const panel = page.locator(".sheet-dialog");
  await panel.waitFor();
  const anchored = await panel.evaluate(async (sheet) => {
    const outer = sheet.closest("dialog")!;
    do {
      await new Promise(requestAnimationFrame);
      outer.scrollTop = 500;
      if (outer.scrollTop || sheet.getBoundingClientRect().bottom < innerHeight - 1) return false;
    } while (sheet.getAnimations().some(animation => animation.playState === "running"));
    return true;
  });
  expect(anchored).toBe(true);
  const title = panel.getByPlaceholder("Kinder Bueno");
  await title.tap();
  await expect(title).toBeFocused();
  await page.keyboard.type("On the go");
  await expect(title).toHaveCSS("outline-style", "none");
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: innerHeight - 344 },
      offsetTop: { configurable: true, value: 24 },
    });
    viewport.dispatchEvent(new Event("resize"));
  });
  const bottom = () => panel.evaluate(el => Math.round(el.getBoundingClientRect().bottom));
  await expect.poll(bottom).toBe(554);
  await title.blur();
  await expect.poll(bottom).toBe(874);
  const date = panel.locator(".date-trigger");
  await date.tap();
  await expect(date).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Escape");
  await expect(date).toBeFocused();
  await expect(date).toHaveCSS("outline-style", "solid");
});
