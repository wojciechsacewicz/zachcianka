import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import type { D1Database } from "@cloudflare/workers-types";
import { createTestMiniflare } from "./test-support/miniflare.js";

import { createApp } from "./app.js";
import { noteSummaries, readNote } from "./shared-notes.js";
import { Store } from "./storage.js";
import { jpeg } from "./test-support/images.js";

const origin = "http://localhost:3000";
const mf = createTestMiniflare("friend-notes");
let db: Store, app: ReturnType<typeof createApp>;

before(async () => {
  const DB = (await mf.getD1Database("DB")) as unknown as D1Database;
  db = new Store(DB);
  app = createApp({ DB });
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir).filter(name => name.endsWith(".sql")).sort()) {
    for (const sql of readFileSync(new URL(name, dir), "utf8").split(";")) {
      if (sql.trim()) await db.run(sql);
    }
  }
});
after(() => mf.dispose());

async function login(username: string) {
  let cookie = "";
  function request(path: string, method = "GET", data?: unknown) {
    const headers = new Headers({ origin, cookie, "content-type": "application/json" });
    if (data instanceof Uint8Array) {
      headers.set("content-type", "image/jpeg");
      headers.set("x-attachment-id", crypto.randomUUID());
    }
    const body = data instanceof Uint8Array ? new Uint8Array(data) : JSON.stringify(data);
    return app(new Request(origin + path, { method, headers, body }));
  }
  async function json(path: string, method = "GET", data?: unknown) {
    const res = await request(path, method, data);
    assert.ok(res.ok, method + " " + path + " returned " + res.status);
    return (await res.json()) as Record<string, any>;
  }
  const credentials = { username, password: "Test-only-1234!" };
  const { user } = await json("/api/auth/register", "POST", { ...credentials, displayName: username });
  const session = await request("/api/auth/login", "POST", credentials);
  assert.equal(session.status, 200);
  cookie = session.headers.get("set-cookie")!.split(";")[0]!;
  return { request, json, actor: (await db.user(user.id))! };
}

test("only accepted friends can share private notes and screenshots without a list", async () => {
  const a = await login("sender"), b = await login("recipient"), outsider = await login("third");
  const input = { partnerId: b.actor.id, body: "Private" };
  await a.json("/api/friends", "POST", { username: b.actor.username });
  assert.deepEqual((await b.json("/api/notes")).people, []);
  assert.equal((await a.request("/api/notes", "POST", input)).status, 404);
  await b.json("/api/friends/" + a.actor.id + "/accept", "POST");
  assert.equal((await b.request("/api/notes", "POST", input)).status, 404);
  const { note } = await a.json("/api/notes", "POST", input);
  const path = "/api/notes/" + note.id;
  const patch = { body: "Updated", expectedRevision: 1 };
  assert.equal((await b.json(path, "PATCH", patch)).note.revision, 2);
  assert.equal((await a.request(path, "PATCH", patch)).status, 409);
  const { attachment } = await b.json(path + "/attachments", "POST", jpeg);
  const image = "/api/note-attachments/" + attachment.id;
  assert.deepEqual(new Uint8Array(await (await a.request(image)).arrayBuffer()), jpeg);
  const feed = await a.json("/api/notes");
  assert.equal(feed.people[0].id, b.actor.id);
  assert.deepEqual(feed.notes[0].attachments, [attachment]);
  const summary = await noteSummaries(db, b.actor, 1);
  assert.equal(summary.people[0]?.id, a.actor.id);
  assert.equal(summary.notes[0]?.partner_id, a.actor.id);
  assert.deepEqual((await readNote(db, a.actor, note.id)).attachments, [attachment]);
  assert.equal((await outsider.request(image)).status, 404);
  await assert.rejects(readNote(db, outsider.actor, note.id), { code: "not_found" });
  await a.json("/api/friends/" + b.actor.id, "DELETE");
  for (const client of [a, b]) {
    assert.deepEqual(await client.json("/api/notes"), { people: [], notes: [] });
    assert.deepEqual(await noteSummaries(db, client.actor, 1), { people: [], notes: [], nextCursor: null });
    await assert.rejects(readNote(db, client.actor, note.id), { code: "not_found" });
    assert.equal((await client.request(path, "PATCH", { ...patch, expectedRevision: 2 })).status, 404);
    assert.equal((await client.request(path + "?revision=2", "DELETE")).status, 404);
    assert.equal((await client.request(path + "/attachments", "POST", jpeg)).status, 404);
    assert.equal((await client.request(image)).status, 404);
    assert.equal((await client.request(image, "DELETE")).status, 404);
  }
});

test("an active list preserves pair access after unfriend, archiving leaves only read-only list notes", async () => {
  const a = await login("listowner"), b = await login("listeditor");
  await a.json("/api/friends", "POST", { username: b.actor.username });
  await b.json("/api/friends/" + a.actor.id + "/accept", "POST");
  const list = "/api/lists/" + (await a.json("/api/home")).detail.list.id;
  await a.json(list + "/invite", "POST", { username: b.actor.username, role: "editor" });
  const [invite] = (await b.json("/api/home")).invitations;
  await b.json("/api/invitations/" + invite.id + "/accept", "POST", {});
  const input = { partnerId: a.actor.id, body: "Pair" };
  const { note } = await b.json("/api/notes", "POST", input);
  assert.equal((await b.json("/api/notes")).people.length, 1);
  await b.json("/api/friends/" + a.actor.id, "DELETE");
  assert.equal((await readNote(db, a.actor, note.id)).body, "Pair");
  const { note: local } = await a.json(list + "/notes", "POST", { body: "List" });
  const path = "/api/notes/" + local.id;
  const { attachment } = await b.json(path + "/attachments", "POST", jpeg);
  const image = "/api/note-attachments/" + attachment.id;
  await a.json(list, "PATCH", { archived: true });
  const feed = await b.json("/api/notes");
  assert.deepEqual(feed.people, []);
  assert.deepEqual(feed.notes.map(({id, can_edit}: {id:string; can_edit:number}) => [id, can_edit]), [[local.id, 0]]);
  assert.equal((await b.request("/api/notes", "POST", input)).status, 404);
  await assert.rejects(readNote(db, b.actor, note.id), { code: "not_found" });
  assert.equal((await b.request(image)).status, 200);
  assert.equal((await b.request(image, "DELETE")).status, 403);
  assert.equal((await b.request(path + "/attachments", "POST", jpeg)).status, 403);
  assert.equal((await b.request(path, "PATCH", { body: "Edit", expectedRevision: 1 })).status, 403);
  assert.equal((await b.request(path + "?revision=1", "DELETE")).status, 403);
  assert.equal((await b.request(list + "/notes", "POST", { body: "New" })).status, 403);
});
