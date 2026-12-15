import { expect, test } from "@playwright/test";

test("item links survive login, select fulfilled wishes and respect access", async ({
  page,
  request,
  baseURL,
}) => {
  const username = "link" + crypto.randomUUID().slice(0, 8);
  const password = "TestAccount2026!";
  const headers = { Origin: baseURL!, "cf-connecting-ip": "198.18.6.112" };
  const signup = await request.post("/api/auth/register", {
    headers,
    data: { username, password, displayName: "River" },
  });
  await expect(signup).toBeOK();
  const list = (await (await request.get("/api/home")).json()).detail.list;
  const add = await request.post("/api/lists/" + list.id + "/items", {
    headers,
    data: { title: "Hiking shoes", note: "Size **42**" },
  });
  await expect(add).toBeOK();
  const { item } = await add.json();
  await expect(
    await request.patch("/api/items/" + item.id, {
      headers,
      data: { completed: true },
    }),
  ).toBeOK();
  const link = "/?item=" + item.id;
  await page.goto(link);
  await page.locator("input[name=username]").fill(username);
  await page.locator("input[name=password]").fill(password);
  await page.locator("button[type=submit]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Hiking shoes");
  await expect(dialog.locator("strong")).toContainText("42");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".wish-row")).toContainText("Hiking shoes");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Wishes" })).toBeVisible();
  await expect(dialog).toBeHidden();

  await page.context().clearCookies();
  await expect(
    await page.request.post("/api/auth/register", {
      headers,
      data: { username: username + "b", password, displayName: "Brook" },
    }),
  ).toBeOK();
  await page.goto(link);
  await expect(page.getByRole("status")).toContainText("no longer available");
  await expect(page.getByText("Hiking shoes")).toHaveCount(0);
  await expect(dialog).toBeHidden();
});

test("notes, participants and archived lists have stable destinations", async ({
  page,
  baseURL,
}) => {
  const headers = { Origin: baseURL!, "cf-connecting-ip": "198.18.6.113" };
  const request = page.request;
  await expect(
    await request.post("/api/auth/register", {
      headers,
      data: {
        username: "link" + crypto.randomUUID().slice(0, 8),
        password: "TestAccount2026!",
        displayName: "Alex",
      },
    }),
  ).toBeOK();
  const { list } = await (
    await request.post("/api/lists", {
      headers,
      data: { kind: "shopping", name: "Picnic", emoji: "🧺" },
    })
  ).json();
  const { note } = await (
    await request.post("/api/lists/" + list.id + "/notes", {
      headers,
      data: { title: "Fruit", body: "Bring pears" },
    })
  ).json();
  await page.goto("/?note=" + note.id);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Bring pears");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator(".sticky")).toContainText("Fruit");
  await expect(dialog).toBeHidden();
  await page.goto("/?list=" + list.id + "&view=members");
  await expect(dialog.locator(".member-manager")).toContainText("Alex");
  await expect(
    await request.patch("/api/lists/" + list.id, {
      headers,
      data: { archived: true },
    }),
  ).toBeOK();
  await page.goto("/?list=" + list.id);
  await expect(page.getByRole("heading", { name: "Picnic" })).toBeVisible();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "Add", exact: true }),
  ).toHaveCount(0);
});
