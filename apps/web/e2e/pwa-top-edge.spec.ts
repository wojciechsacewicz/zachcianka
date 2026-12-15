import {expect, test} from "@playwright/test";

test("installed app uses the full viewport, respects zoom and starts with an offline shell",async({page,context})=>{
  await page.goto("/login");
  const viewport=await page.locator('meta[name=viewport]').getAttribute("content");
  expect(viewport).toContain("viewport-fit=cover");
  expect(viewport).toContain("interactive-widget=resizes-content");
  expect(viewport).not.toMatch(/maximum-scale|user-scalable/);
  const manifest=await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    const link=document.querySelector<HTMLLinkElement>('link[rel=manifest]')!;
    return fetch(link.href).then(r=>r.json());
  });
  expect(manifest).toMatchObject({display:"standalone",scope:"/",start_url:"/"});
  for(const colorScheme of ["dark","light"] as const){
    await page.emulateMedia({colorScheme});
    const colors=await page.evaluate(()=>{
      const meta=[...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].find(el=>matchMedia(el.media).matches)!;
      const el=document.createElement("div");
      el.style.color=meta.content;
      document.body.appendChild(el);
      const color=getComputedStyle(el).color;
      el.remove();
      return {color,bg:getComputedStyle(document.body).backgroundColor};
    });
    expect(colors.bg).toBe(colors.color);
  }
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("heading",{name:"Sign in"})).toBeVisible();
});
