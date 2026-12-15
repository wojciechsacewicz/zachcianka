import { expect, test, type Page } from "@playwright/test";

async function expectPalette(page: Page, mode: "light" | "dark") {
  const dark = mode === "dark";
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    dark ? "rgb(0, 0, 0)" : "rgb(242, 242, 247)",
  );
  const group = page.locator("fieldset.account-group");
  await expect(group).toHaveCSS(
    "background-color",
    dark ? "rgb(28, 28, 30)" : "rgb(255, 255, 255)",
  );
  await expect(group).toHaveCSS(
    "color",
    dark ? "rgb(250, 250, 250)" : "rgb(23, 23, 25)",
  );
  await expect(page.locator("html")).toHaveCSS("color-scheme", mode);
  const chrome = await page.locator("meta[name=theme-color]").evaluateAll(
    (tags) => tags.find((tag) => matchMedia(tag.getAttribute("media") ?? "").matches)
      ?.getAttribute("content"),
  );
  expect(chrome).toBe(dark ? "#000000" : "#f2f2f7");
}

test("theme overrides the device immediately, persists and returns to automatic colors", async ({
  page,
  baseURL,
}) => {
  const account = await page.request.post("/api/auth/register", {
    headers: { Origin: baseURL!, "cf-connecting-ip": "198.18.39.1" },
    data: {
      username: "theme" + crypto.randomUUID().slice(0, 8),
      displayName: "Theme",
      password: "TestAccount2026!",
    },
  });
  await expect(account).toBeOK();
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/?view=settings");
  const theme = page.getByRole("radiogroup", { name: "Theme" });
  const choice = (name: string) => theme.getByRole("radio", { name });
  const saved = () => page.waitForResponse(
    (r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH" && r.ok(),
  );
  await expect(choice("Device")).toBeChecked();
  await expectPalette(page, "light");

  const gate = Promise.withResolvers<void>();
  await page.route("**/api/settings", async (route) => {
    await gate.promise;
    await route.continue();
  }, { times: 1 });
  const darkSaved = saved();
  try {
    await choice("Dark").click();
    await expectPalette(page, "dark");
    await choice("Light").click();
    await expectPalette(page, "light");
    await choice("Dark").click();
    await expectPalette(page, "dark");
  } finally {
    gate.resolve();
  }
  await darkSaved;
  await page.reload();
  await expect(choice("Dark")).toBeChecked();
  await expectPalette(page, "dark");

  await page.emulateMedia({ colorScheme: "dark" });
  await Promise.all([saved(), choice("Light").click()]);
  await expectPalette(page, "light");
  await Promise.all([saved(), choice("Device").click()]);
  await expectPalette(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expectPalette(page, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectPalette(page, "dark");

  await page.route("**/api/settings", (route) =>
    route.fulfill({ status: 503, json: { message: "Theme save failed" } }),
  );
  await choice("Light").click();
  await expect(page.getByText("Theme save failed")).toBeVisible();
  await expect(choice("Device")).toBeChecked();
  await expectPalette(page, "dark");
});
