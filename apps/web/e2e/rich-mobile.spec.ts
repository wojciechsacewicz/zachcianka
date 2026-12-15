import {
  devices,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

const android = {
  ...devices["Pixel 5"],
  viewport: { width: 360, height: 800 },
  locale: "en-US",
};
test.use(android);

async function register(page: Page, origin: string) {
  const username =
    "rich" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const response = await page.context().request.post("/api/auth/register", {
    headers: { Origin: origin },
    data: { username, displayName: username, password: "TestAccount2026!" },
  });
  await expect(response).toBeOK();
  return username;
}

async function compose(form: Locator) {
  const field = form.locator("textarea");
  await field.tap();
  await field.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Plain fallback");
    data.setData(
      "text/html",
      '<span style="font-weight:700">Buy</span> <em>milk</em> <a href="javascript:alert(1)">today</a><script>hidden()</script>',
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(field).toHaveValue("**Buy** *milk* today");
  const buffer = await form.page().screenshot();
  await form
    .locator("input[type=file]:not([capture])")
    .setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer });
  await expect(form.locator("figure img")).toBeVisible();
  await form.locator("button[type=submit]").tap();
}

async function verifyContent(view: Locator) {
  const markdown = view.locator(".markdown");
  await expect(markdown.locator("strong")).toHaveText("Buy");
  await expect(markdown.locator("em")).toHaveText("milk");
  await expect(markdown).toHaveText("Buy milk today");
  await expect(markdown.locator("a,script")).toHaveCount(0);
  const photo = view.locator('img[src^="/api/"]');
  await expect(photo).toBeVisible();
  await expect
    .poll(() =>
      photo.evaluate(
        (img) => img instanceof HTMLImageElement && img.naturalWidth > 0,
      ),
    )
    .toBe(true);
}

test("checklist items and notes retain safe formatted paste and a phone screenshot", async ({
  page,
  baseURL,
}) => {
  await register(page, baseURL!);
  const response = await page.context().request.post("/api/lists", {
    headers: { Origin: baseURL! },
    data: { name: "Groceries", kind: "shopping" },
  });
  await expect(response).toBeOK();
  const url = "/?list=" + (await response.json()).list.id;
  await page.goto(url);
  const add = page.getByRole("button", { name: "Add", exact: true });
  const dialog = page.locator(".sheet-dialog");
  await add.tap();
  await dialog.getByPlaceholder("Milk").fill("Dairy");
  await compose(dialog);
  await expect(dialog).toBeHidden();
  await page.goto(url);
  await page.getByRole("button", { name: "Details · Dairy" }).tap();
  await verifyContent(dialog);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Edit", exact: true }).tap();
  await dialog.getByRole("button", { name: "Preview" }).tap();
  await verifyContent(dialog);
  await dialog.locator(".photo-open").tap();
  const photo = page.locator(".photo-viewer");
  await expect(photo).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  for (const y of [216, 256, 320, 385]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: y === 216 ? "touchStart" : "touchMove",
      touchPoints: [{ x: 137, y, id: 1 }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
  await expect(photo).toBeHidden();
  await dialog.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(dialog).toBeHidden();

  const notes = page.getByRole("tab", { name: "Notes" });
  await notes.tap();
  await add.tap();
  await dialog.getByPlaceholder("A little reminder").fill("Shopping reminder");
  await compose(dialog);
  await expect(dialog).toBeHidden();
  await page.goto("/");
  await notes.tap();
  await page.locator(".sticky").filter({ hasText: "Shopping reminder" }).tap();
  await verifyContent(dialog);
});

test("inbox recipient sees safe formatted paste and the attached screenshot", async ({
  page,
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ ...android, baseURL });
  try {
    const other = await context.newPage();
    const username = await register(other, baseURL!);
    await register(page, baseURL!);
    const headers = { Origin: baseURL! };
    await expect(
      await page.context().request.post("/api/lists", {
        headers,
        data: {
          name: "Shared",
          kind: "shopping",
          shareWith: { username, role: "editor" },
        },
      }),
    ).toBeOK();
    const { invitations } = await (
      await context.request.get("/api/dashboard")
    ).json();
    await expect(
      await context.request.post(
        `/api/invitations/${invitations[0].id}/accept`,
        { headers, data: {} },
      ),
    ).toBeOK();
    await page.goto("/");
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .tap();
    await page.getByRole("button", { name: "New message" }).tap();
    await page.getByRole("combobox", { name: "Recipient" }).tap();
    await page.getByRole("option", { name: new RegExp(username) }).tap();
    await page
      .getByRole("textbox", { name: "Title" })
      .fill("Shopping reminder");
    await page.getByRole("button", {name: "Photo and link"}).tap();
    await compose(page.locator(".inbox-compose"));
    await expect(page.getByText("Saved to recipient's inbox")).toBeVisible();
    await other.goto("/");
    await other
      .getByRole("button", { name: "Notifications", exact: true })
      .tap();
    await other
      .locator(".inbox-row")
      .filter({ hasText: "Shopping reminder" })
      .tap();
    await verifyContent(other.locator(".account-message"));
    await other.locator(".account-message .photo-open").tap();
    const viewer = other.getByRole("dialog", { name: "Message photo" });
    await expect(viewer).toBeVisible();
    await viewer.getByRole("button", { name: "Close" }).tap();
    await expect(viewer).toBeHidden();
    await expect(other.locator(".account-message")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("list color, inline links and destructive confirmation stay inside the app", async ({
  page,
  baseURL,
}) => {
  await register(page, baseURL!);
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const sheet = page.locator(".sheet-dialog");
  await button("List options").tap();
  await page.getByRole("menuitem", { name: "Edit" }).tap();
  await button("List color").tap();
  await page.getByRole("textbox", { name: "HEX" }).fill("#157d63");
  await page.locator(".palette").getByRole("button", { name: "Save" }).tap();
  await sheet.locator("button[type=submit]").tap();
  await expect(sheet).toBeHidden();
  await page.reload();
  const home = await (await page.request.get("/api/home")).json();
  expect(home.detail.list.accent).toBe("#157d63");
  expect(home.user.accent).toBe("#007aff");
  await button("Add").tap();
  await sheet.getByPlaceholder("Kinder Bueno").fill("Weekend plan");
  await sheet.locator("textarea").fill("Route");
  await sheet.locator("textarea").selectText();
  await button("Link").tap();
  await page
    .getByRole("textbox", { name: "Link URL" })
    .fill("https://example.org/map");
  await button("Insert link").tap();
  await button("Preview").tap();
  await expect(sheet.getByRole("link", { name: "Route" })).toHaveAttribute(
    "href",
    "https://example.org/map",
  );
  await sheet.locator("button[type=submit]").tap();
  const row = page.locator(".wish-row").filter({ hasText: "Weekend plan" });
  await row.tap();
  await button("Edit").tap();
  const confirm = page.getByRole("alertdialog");
  await sheet.getByRole("button", { name: "Delete", exact: true }).tap();
  await confirm.getByRole("button", { name: "Cancel" }).tap();
  await expect(sheet.getByPlaceholder("Kinder Bueno")).toHaveValue(
    "Weekend plan",
  );
  await sheet.getByRole("button", { name: "Delete", exact: true }).tap();
  await confirm.getByRole("button", { name: "Delete" }).tap();
  await expect(sheet).toBeHidden();
  await expect(row).toHaveCount(0);
});
