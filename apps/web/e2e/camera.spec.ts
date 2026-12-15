import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { jpeg } from "../../api/src/test-support/images";

async function register(request: APIRequestContext, origin: string) {
  const username = "cam" + crypto.randomUUID().slice(0, 8);
  await expect(
    await request.post("/api/auth/register", {
      headers: { Origin: origin, "cf-connecting-ip": "198.18.2.201" },
      data: { username, displayName: username, password: "TestAccount2026!" },
    }),
  ).toBeOK();
  return username;
}

async function capture(scope: Locator) {
  const [chooser] = await Promise.all([
    scope.page().waitForEvent("filechooser"),
    scope.getByRole("button", { name: "Take photo", exact: true }).tap(),
  ]);
  expect(chooser.isMultiple()).toBe(false);
  expect(await chooser.element().getAttribute("accept")).toBe("image/*");
  expect(await chooser.element().getAttribute("capture")).toBe("environment");
  await chooser.setFiles({
    name: "camera.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(jpeg),
  });
}

test("item and note cameras accept a retake of the same photo", async ({
  page,
  baseURL,
}) => {
  await register(page.request, baseURL!);
  await page.goto("/");
  const dialog = page.locator(".sheet-dialog");
  for (const tab of ["Wishes", "Notes"]) {
    await page.getByRole("tab", { name: tab }).tap();
    await page.getByRole("button", { name: "Add", exact: true }).tap();
    const photo = dialog.locator("figure img");
    await capture(dialog);
    await expect(photo).toBeVisible();
    await dialog.getByRole("button", { name: "Remove photo" }).tap();
    await expect(photo).toHaveCount(0);
    await capture(dialog);
    await expect(photo).toBeVisible();
    await dialog.getByRole("button", { name: "Remove photo" }).tap();
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(dialog).toBeHidden();
  }
});

test("camera photos can be used as a message icon and attachment together", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: baseURL! };
  const username = await register(request, baseURL!);
  await register(page.request, baseURL!);
  await expect(
    await page.request.post("/api/lists", {
      headers,
      data: {
        name: "Shared",
        kind: "shopping",
        shareWith: { username, role: "editor" },
      },
    }),
  ).toBeOK();
  const { invitations } = await (await request.get("/api/dashboard")).json();
  await expect(
    await request.post(`/api/invitations/${invitations[0].id}/accept`, {
      headers,
      data: {},
    }),
  ).toBeOK();
  await page.goto("/");
  await page.getByRole("button", { name: "Notifications", exact: true }).tap();
  await page.getByRole("button", { name: "New message" }).tap();
  const form = page.locator(".inbox-compose");
  const icon = form.getByRole("button", { name: "Choose icon" });
  await icon.tap();
  const send = form.getByRole("button", { name: "Send", exact: true });
  await send.scrollIntoViewIfNeeded();
  await expect(send).toBeInViewport({ ratio: 1 });
  const plus = await page.locator(".dock-create").boundingBox();
  await expect.poll(() => send.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(plus!.y);
  await capture(form.getByRole("group", { name: "Choose icon" }));
  await expect(icon.locator("img")).toHaveAttribute("src", /^data:image\//);
  await form.getByRole("button", { name: "Photo and link" }).tap();
  await capture(form);
  await expect(form.locator("figure img")).toBeVisible();
  await expect(icon.locator("img")).toHaveAttribute("src", /^data:image\//);
});

test.describe("desktop", () => {
  test.use({ hasTouch: false, isMobile: false, viewport: { width: 1280, height: 800 } });

  test("the gallery remains the only file picker action", async ({ page, baseURL }) => {
    await register(page.request, baseURL!);
    await page.goto("/");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const dialog = page.locator(".sheet-dialog");
    await expect(dialog.getByRole("button", { name: "Add photo" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Take photo" })).toBeHidden();
    await expect(dialog.getByRole("button", { name: "Paste photo" })).toBeVisible();
  });
});
