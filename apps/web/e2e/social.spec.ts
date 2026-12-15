import {
  type APIRequestContext,
  devices,
  expect,
  test,
} from "@playwright/test";

const mobile = { ...devices["Pixel 5"], locale: "en-US" };
test.use(mobile);

let account = 0;
async function register(
  api: APIRequestContext,
  origin: string,
  displayName: string,
) {
  const username = "social" + crypto.randomUUID().slice(0, 8);
  const response = await api.post("/api/auth/register", {
    headers: { Origin: origin, "cf-connecting-ip": "198.18.6." + ++account },
    data: { username, displayName, password: "TestAccount2026!" },
  });
  await expect(response).toBeOK();
  return username;
}

async function read(api: APIRequestContext, path: string) {
  const response = await api.get(path);
  await expect(response).toBeOK();
  return response.json();
}

test("a friend link waits for confirmation, then the new friend can send a message from the contact profile", async ({
  page,
  browser,
  baseURL,
}) => {
  const alex = await register(page.request, baseURL!, "Alex");
  const sam = await browser.newPage({ ...mobile, baseURL });
  try {
    const username = await register(sam.request, baseURL!, "Sam");
    await page.goto("/?friend=" + username);
    await expect(page.getByPlaceholder("@username")).toHaveValue(username);
    expect(await read(sam.request, "/api/people")).toMatchObject({
      incoming: [],
    });
    await page.getByRole("button", { name: "Send friend request" }).tap();
    await expect(page.locator(".connections-outgoing")).toContainText(
      "@" + username,
    );

    await sam.goto("/?view=people");
    const incoming = sam.locator(".connections-incoming");
    await expect(incoming).toContainText("@" + alex);
    await incoming.getByRole("button", { name: "Accept" }).tap();
    await sam
      .locator(".connections-friends")
      .getByRole("button", { name: /Alex/ })
      .tap();
    await expect(sam.getByRole("heading", { name: "Alex" })).toBeVisible();
    await expect(sam.getByText("@" + alex, { exact: true })).toBeVisible();
    await sam.getByRole("button", { name: "Message", exact: true }).tap();
    await expect(
      sam.getByRole("combobox", { name: "Recipient" }),
    ).toContainText("@" + alex);
    await sam.getByRole("button", { name: "Choose icon" }).tap();
    await sam.getByRole("button", { name: "Coffee", exact: true }).tap();
    await sam.getByRole("textbox", { name: "Title" }).fill("Coffee break");
    await sam
      .getByRole("textbox", { name: "Message" })
      .fill("Meet at the park?");
    await sam.getByRole("button", { name: "Send", exact: true }).tap();
    await expect(sam.getByText("Saved to recipient's inbox")).toBeVisible();

    await page.goto("/");
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .tap();
    const row = page.locator(".inbox-row").filter({ hasText: "Coffee break" });
    await expect(row.getByRole("img", { name: "Unread" })).toBeVisible();
    await expect(row.locator("img")).toHaveAttribute("src", "/push/coffee.png");
    await row.tap();
    await expect(
      page.getByRole("heading", { name: "Coffee break" }),
    ).toBeVisible();
    await expect(page.getByText("Meet at the park?")).toBeVisible();
    await expect
      .poll(
        async () =>
          (await read(page.request, "/api/notifications")).notifications,
      )
      .toContainEqual(
        expect.objectContaining({
          title: "Coffee break",
          read_at: expect.any(String),
        }),
      );
  } finally {
    await sam.close();
  }
});

test("a private group invites all members only when its shopping list is created", async ({
  page,
  request,
  playwright,
  baseURL,
}) => {
  await register(page.request, baseURL!, "Owner");
  const second = await playwright.request.newContext({ baseURL });
  try {
    const guests = [request, second];
    const names = [
      await register(request, baseURL!, "Kim"),
      await register(second, baseURL!, "Jo"),
    ];
    await page.goto("/?view=people");
    await page.getByRole("button", { name: "New group" }).tap();
    const dialog = page.locator(".sheet-dialog");
    await dialog.getByLabel("Group name").fill("Housemates");
    for (const name of names) {
      await dialog.getByPlaceholder("@username").fill(name);
      await dialog.getByRole("button", { name: "Add", exact: true }).tap();
    }
    await dialog.getByRole("button", { name: "Save" }).tap();
    const create = page.getByRole("button", { name: "New list · Housemates" });
    await expect(create).toBeVisible();
    for (const guest of guests) {
      expect(await read(guest, "/api/people")).toMatchObject({ groups: [] });
      expect(await read(guest, "/api/dashboard")).toMatchObject({
        invitations: [],
      });
    }

    await create.tap();
    for (const name of names) {
      await expect(dialog.locator(".share-recipients")).toContainText(
        "@" + name,
      );
    }
    const access = dialog.getByRole("combobox", { name: "Access" });
    await dialog.getByRole("radio", { name: "Wishes" }).tap();
    await expect(access).toHaveText("Can fulfill");
    await dialog.getByRole("radio", { name: "Shopping" }).tap();
    await expect(access).toHaveText("Can edit");
    await dialog.getByPlaceholder("Weekend groceries").fill("Picnic supplies");
    await dialog.getByRole("button", { name: "Create and invite" }).tap();
    await expect(
      page.getByRole("heading", { name: /Picnic supplies/ }),
    ).toBeVisible();
    for (const guest of guests) {
      expect(await read(guest, "/api/dashboard")).toMatchObject({
        invitations: [{ list_name: "Picnic supplies", role: "editor" }],
      });
    }
  } finally {
    await second.dispose();
  }
});

test("profile edits persist without changing the account handle", async ({
  page,
  baseURL,
}) => {
  const username = await register(page.request, baseURL!, "Pat");
  await page.goto("/?view=profile");
  await page.getByRole("button", { name: "Edit profile" }).tap();
  await page.getByLabel("Display name").fill("Pat Rivera");
  await page.getByLabel("About me").fill("Always up for a hike.");
  await page.getByRole("button", { name: "Save", exact: true }).tap();
  const identity = page.locator(".account-person");
  await expect(identity.getByRole("heading")).toHaveText("Pat Rivera");
  await page.reload();
  await expect(identity.getByRole("heading")).toHaveText("Pat Rivera");
  await expect(identity).toContainText("@" + username);
  await expect(identity).toContainText("Always up for a hike.");
});

test("owners cancel pending invitations and people change their password in Settings", async ({
  page,
  browser,
  baseURL,
}) => {
  const guest = await browser.newContext({ ...mobile, baseURL });
  const sam = await register(guest.request, baseURL!, "Sam");
  await guest.close();
  const alex = await register(page.request, baseURL!, "Alex");
  const headers = { Origin: baseURL! };
  const { list } = await (
    await page.request.post("/api/lists", {
      headers,
      data: { kind: "shopping", name: "Picnic" },
    })
  ).json();
  await expect(
    await page.request.post(`/api/lists/${list.id}/invite`, {
      headers,
      data: { username: sam },
    }),
  ).toBeOK();

  await page.goto(`/?list=${list.id}&view=members`);
  const members = page.locator(".member-manager");
  await expect(members).toContainText("invitation pending");
  await members.getByRole("button", { name: "Cancel invitation: Sam" }).click();
  await expect(members).not.toContainText("invitation pending");
  expect((await read(page.request, `/api/lists/${list.id}`)).pendingInvites).toEqual([]);
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByLabel("Current password").fill("TestAccount2026!");
  await page.getByLabel("New password, at least 10 characters").fill("NewAccount2026!");
  await page.locator(".account-form").getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed. Other devices were signed out.")).toBeVisible();
  const login = await browser.newContext({ ...mobile, baseURL });
  await expect(
    await login.request.post("/api/auth/login", {
      headers: { Origin: baseURL!, "cf-connecting-ip": "198.18.6.250" },
      data: { username: alex, password: "NewAccount2026!" },
    }),
  ).toBeOK();
  await login.close();
});
