import { expect, test } from "@playwright/test";

test("shared links use a static cover and never preview private query parameters", async ({
  request,
  baseURL,
}) => {
  const marker = crypto.randomUUID();
  const home = await request.get("/?note=" + marker);
  expect(home.ok()).toBe(true);
  const html = await home.text();
  expect(html).not.toContain(marker);
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  const cover = html.match(/property="og:image" content="([^"]+)"/)?.[1];
  expect(cover).toBe((process.env.VITE_APP_ORIGIN || (process.env.ZACHCIANKA_DOMAIN ? "https://" + process.env.ZACHCIANKA_DOMAIN : "")) + "/zachcianka.png");
  const file = await request.get(new URL(cover!, baseURL).pathname);
  expect(file.headers()["content-type"]).toContain("image/png");
  const bytes = await file.body();
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
});
