import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import type { D1Database } from "@cloudflare/workers-types";
import type { Miniflare } from "miniflare";
import { createTestMiniflare } from "./test-support/miniflare.js";

import { createApp } from "./app.js";
import { Store, storageLimits } from "./storage.js";
import { jpeg, nearCapJpeg, webp, withMetadata } from "./test-support/images.js";

const origin = "http://localhost:3000";
let mf: Miniflare, db: Store, app: ReturnType<typeof createApp>;
before(async () => {
  mf = createTestMiniflare("media");
  const DB = (await mf.getD1Database("DB")) as unknown as D1Database;
  db = new Store(DB);
  app = createApp({ DB });
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (name.startsWith("0012_")) {
      await db.batch([
        {
          sql: "INSERT INTO users(id,username,display_name,password_hash,accent,created_at) VALUES('u','legacy','Legacy','hash','#aaccee','old')",
        },
        {
          sql: "INSERT INTO lists(id,owner_id,name,kind,emoji,created_at,updated_at) VALUES('l','u','Wishlist','wishes','💛','old','old')",
        },
        { sql: "INSERT INTO list_members VALUES('l','u','owner','old',0)" },
        {
          sql: "INSERT INTO items(id,list_id,creator_id,title,created_at,updated_at) VALUES('i','l','u','Gift','old','old')",
        },
        {
          sql: "INSERT INTO attachments VALUES('a','i','image/jpeg',?,1,1,?,'old')",
          values: [jpeg.length, jpeg],
        },
        {
          sql: "INSERT INTO notes(id,list_id,creator_id,body,revision,created_at,updated_at) VALUES('n','l','u','Memo',7,'old','old')",
        },
      ]);
    }
    for (const sql of readFileSync(new URL(name, dir), "utf8")
      .split(";")
      .filter((sql) => sql.trim()))
      await db.run(sql);
  }
});
after(async () => mf.dispose());

async function register(username: string) {
  let cookie = "";
  const request = (
    path: string,
    method = "GET",
    body?: unknown,
    id: string = crypto.randomUUID(),
  ) => {
    const headers = new Headers({ Origin: origin, Cookie: cookie });
    if (body instanceof Uint8Array) {
      headers.set("Content-Type", body === webp ? "image/webp" : "image/jpeg");
      headers.set("X-Attachment-Id", id);
      return app(
        new Request(origin + path, {
          method: "POST",
          headers,
          body: new Uint8Array(body),
        }),
      );
    }
    headers.set("Content-Type", "application/json");
    return app(
      new Request(origin + path, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  };
  async function json(path: string, method = "GET", body?: unknown) {
    const res = await request(path, method, body);
    assert.ok(res.ok, `${path} returned ${res.status}`);
    return (await res.json()) as Record<string, any>;
  }
  const res = await request("/api/auth/register", "POST", {
    username,
    password: "TestAccount2026!",
    displayName: username,
  });
  assert.equal(res.status, 201);
  cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const { user } = (await res.json()) as {
    user: { id: string; accent: string };
  };
  return { user, request, json };
}

test("0012 preserves existing settings, image bytes, membership and note revision", async () => {
  assert.equal((await db.user("u"))?.accent, "#aaccee");
  const list = await db.list("l", "u");
  assert.equal(list?.emoji, "💛");
  assert.equal(list.accent, null);
  assert.deepEqual(
    await db.get("SELECT body,revision FROM notes WHERE id='n'"),
    { body: "Memo", revision: 7 },
  );
  assert.deepEqual(
    (
      await db.get<{ bytes: number[] }>(
        "SELECT bytes FROM attachments WHERE id='a'",
      )
    )?.bytes,
    [...jpeg],
  );
  assert.deepEqual(await db.all("PRAGMA foreign_key_check"), []);
});

test("home selects active lists, supports shared accents and rich media across item kinds", async () => {
  const owner = await register("mediaowner"),
    editor = await register("mediaeditor");
  const home = await owner.json("/api/home");
  assert.deepEqual(home.user, owner.user);
  assert.equal(home.user.accent, "#007aff");
  assert.equal(home.detail.list.emoji, "🔖");
  const wish = home.detail.list.id;
  assert.equal(
    (await editor.json("/api/home?list=" + wish)).detail.list.owner_id,
    editor.user.id,
  );
  for (const kind of ["shopping", "checklist"]) {
    const { list } = await owner.json("/api/lists", "POST", {
      name: kind,
      kind,
      shareWith: { username: "mediaeditor", role: "editor" },
    });
    const path = "/api/lists/" + list.id;
    const [invite] = (await editor.json("/api/home")).invitations;
    await editor.json("/api/invitations/" + invite.id + "/accept", "POST", {});
    assert.equal(
      (await editor.request(path, "PATCH", { accent: "#ff2233" })).status,
      403,
    );
    assert.equal(
      (await owner.request(path, "PATCH", { accent: "red" })).status,
      400,
    );
    await owner.json(path, "PATCH", { accent: "#ff2233" });
    await owner.json(path + "/notes", "POST", {
      title: "Notes open separately",
      body: "Private planning",
    });
    const selected = await editor.json("/api/home?list=" + list.id);
    assert.equal(selected.detail.list.accent, "#ff2233");
    const { notes, ...summary } = await editor.json(path);
    assert.equal(notes[0].body, "Private planning");
    assert.deepEqual(selected.detail, summary);
    assert.deepEqual(
      selected.lists,
      (await editor.json("/api/dashboard")).lists,
    );
    assert.equal(
      (await owner.json(path, "PATCH", { accent: null })).list.accent,
      null,
    );
    const rich = [{ type: "heading", text: "Supplies" }];
    const { item } = await editor.json(path + "/items", "POST", {
      title: "Milk",
      rich,
      priority: 3,
    });
    assert.equal(item.note, "## Supplies");
    const itemPath = "/api/items/" + item.id;
    assert.equal(
      (await editor.json(itemPath, "PATCH", { note: "**Milk**" })).item
        .rich_content,
      null,
    );
    assert.match(
      (await editor.json(itemPath, "PATCH", { rich })).item.rich_content,
      /NoteHeading/,
    );
    assert.equal(
      (
        await editor.request(itemPath, "PATCH", {
          rich: [{ type: "html", html: "<script>" }],
        })
      ).status,
      400,
    );
    const { attachment } = await editor.json(
      itemPath + "/attachments",
      "POST",
      webp,
    );
    const imagePath = "/api/attachments/" + attachment.id;
    assert.deepEqual(
      new Uint8Array(await (await owner.request(imagePath)).arrayBuffer()),
      webp,
    );
    await editor.json(imagePath, "DELETE");
    await owner.json(path, "PATCH", { archived: true });
    assert.equal(
      (await editor.request(itemPath + "/attachments", "POST", jpeg)).status,
      403,
    );
    assert.equal(
      (await owner.json("/api/home?list=" + list.id)).detail.list.id,
      wish,
    );
  }
  await owner.json("/api/lists/" + wish, "PATCH", { archived: true });
  assert.equal((await owner.json("/api/home")).detail, null);
});

test("note images follow list and pair access, retries, concurrent caps, revisions and cascade deletes", async () => {
  const owner = await register("notesowner"),
    viewer = await register("notesviewer");
  const list = "/api/lists/" + (await owner.json("/api/home")).detail.list.id;
  const { note: single } = await owner.json(list + "/notes", "POST", {
    body: "List",
  });
  await owner.json(list + "/invite", "POST", {
    username: "notesviewer",
    role: "viewer",
  });
  const [invite] = (await viewer.json("/api/home")).invitations;
  const post = "/api/notes/" + single.id + "/attachments";
  const { attachment } = await owner.json(post, "POST", jpeg);
  const image = "/api/note-attachments/" + attachment.id;
  assert.equal((await viewer.request(image)).status, 404);
  await viewer.json("/api/invitations/" + invite.id + "/accept", "POST", {});
  assert.equal((await viewer.request(post, "POST", jpeg)).status, 403);
  assert.equal((await viewer.request(image, "DELETE")).status, 403);
  const { note: pair } = await owner.json("/api/notes", "POST", {
    partnerId: viewer.user.id,
    body: "Shared",
  });
  const paired = "/api/notes/" + pair.id + "/attachments";
  const id = crypto.randomUUID();
  const retries = await Promise.all([
    viewer.request(paired, "POST", webp, id),
    owner.request(paired, "POST", webp, id),
  ]);
  assert.deepEqual(
    retries.map((r) => r.status),
    [201, 201],
  );
  assert.deepEqual(await retries[0]!.json(), await retries[1]!.json());
  const uploads = await Promise.all(
    Array.from({ length: 3 }, () => viewer.request(paired, "POST", jpeg)),
  );
  assert.deepEqual(uploads.map((r) => r.status).sort(), [201, 201, 409]);
  const feed = (await viewer.json("/api/notes")).notes;
  assert.deepEqual(
    feed.find((n: { id: string }) => n.id === single.id).attachments,
    [attachment],
  );
  const photos = feed.find((n: { id: string }) => n.id === pair.id).attachments;
  assert.equal(photos.length, 3);
  assert.equal(photos[0].note_id, pair.id);
  assert.ok(!("bytes" in photos[0]));
  const pairedImage = "/api/note-attachments/" + id;
  const read = await owner.request(pairedImage);
  assert.equal(read.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await read.arrayBuffer()), webp);
  await viewer.json(
    "/api/note-attachments/" +
      photos.find((p: { id: string }) => p.id !== id).id,
    "DELETE",
  );
  assert.equal(
    (await viewer.request("/api/notes/" + pair.id + "?revision=2", "DELETE"))
      .status,
    409,
  );
  await viewer.json(list + "/leave", "POST", {});
  assert.equal((await viewer.request(image)).status, 404);
  assert.equal((await owner.request(pairedImage)).status, 404);
  assert.equal((await viewer.request(pairedImage, "DELETE")).status, 404);
  assert.equal((await owner.request(paired, "POST", webp)).status, 404);
  await owner.json(list + "/invite", "POST", {
    username: "notesviewer",
    role: "viewer",
  });
  const [again] = (await viewer.json("/api/home")).invitations;
  await viewer.json("/api/invitations/" + again.id + "/accept", "POST", {});
  await viewer.json("/api/notes/" + pair.id + "?revision=1", "DELETE");
  await owner.json("/api/notes/" + single.id + "?revision=1", "DELETE");
  assert.deepEqual(await db.all("SELECT id FROM note_attachments"), []);
});

test("note uploads share the owner quota with existing item photos", async () => {
  const owner = await register("mixedquota");
  const list = "/api/lists/" + (await owner.json("/api/home")).detail.list.id;
  const { item } = await owner.json(list + "/items", "POST", {
    title: "Quota",
  });
  const { note } = await owner.json(list + "/notes", "POST", { body: "Quota" });
  await db.run(
    `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<?)
 INSERT INTO attachments SELECT 'quota'||x,?,'image/jpeg',307200,1,1,zeroblob(307200),'old' FROM n`,
    Math.floor(storageLimits.ownerBytes / 307200) - 1,
    item.id,
  );
  const path = "/api/notes/" + note.id + "/attachments";
  assert.equal((await owner.request(path, "POST", nearCapJpeg())).status, 201);
  assert.equal((await owner.request(path, "POST", nearCapJpeg())).status, 409);
  await owner.json(list, "PATCH", { archived: true });
  assert.equal((await owner.request(path, "POST", jpeg)).status, 403);
  await owner.json(list, "DELETE");
  assert.deepEqual(await db.all("SELECT id FROM note_attachments"), []);
});

test("uploads drop location and camera metadata before storage", async () => {
  const owner = await register("exifowner");
  const list = (await owner.json("/api/home")).detail.list.id;
  const { item } = await owner.json(`/api/lists/${list}/items`, "POST", {
    title: "Holiday photo",
  });
  const tagged = withMetadata(jpeg, "Exif\0\0GPS 52.2297N 21.0122E");
  const { attachment } = await owner.json(
    `/api/items/${item.id}/attachments`,
    "POST",
    tagged,
  );
  const stored = new Uint8Array(
    await (await owner.request("/api/attachments/" + attachment.id)).arrayBuffer(),
  );
  assert.deepEqual(stored, jpeg);
});
