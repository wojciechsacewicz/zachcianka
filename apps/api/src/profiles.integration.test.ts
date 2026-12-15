import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import type { D1Database } from "@cloudflare/workers-types";
import type { Miniflare } from "miniflare";
import { createTestMiniflare } from "./test-support/miniflare.js";

import { createApp } from "./app.js";
import { getPublicProfile, updateProfile } from "./profiles.js";
import { passwordHash } from "./security.js";
import { Store } from "./storage.js";

const origin = "http://localhost:3000";
const password = "ProfileTest2026!";
let mf: Miniflare, db: Store, app: ReturnType<typeof createApp>;

before(async () => {
  mf = createTestMiniflare("profiles");
  const DB = (await mf.getD1Database("DB")) as unknown as D1Database;
  db = new Store(DB);
  app = createApp({ DB });
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (name === "0014_profiles.sql") {
      const hash = await passwordHash(password);
      for (const id of ["legacy", "neighbour"]) {
        await db.run(
          "INSERT INTO users(id,username,display_name,password_hash,created_at) VALUES(?,?,?,?,?)",
          id,
          id,
          id,
          hash,
          "old",
        );
      }
    }
    for (const sql of readFileSync(new URL(name, dir), "utf8").split(";")) {
      if (sql.trim()) await db.run(sql);
    }
  }
});
after(async () => mf.dispose());

test("existing logins remain reserved when a migrated account is renamed", async () => {
  const legacy = (await db.user("legacy"))!;
  const neighbour = (await db.user("neighbour"))!;
  assert.deepEqual(await getPublicProfile(db, legacy, legacy.id), {
    id: legacy.id,
    username: "legacy",
    displayName: "legacy",
    avatar: null,
    bio: "",
  });
  const rename = { username: "new_login", currentPassword: password };
  await updateProfile(db, legacy, rename);
  await assert.rejects(
    updateProfile(db, neighbour, { ...rename, username: "legacy" }),
    { code: "username_taken" },
  );
  await assert.rejects(getPublicProfile(db, neighbour, legacy.id), {
    status: 404,
  });
});

function request(path: string, method: string, cookie = "", data?: unknown) {
  return app(
    new Request(origin + path, {
      method,
      headers: {
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    }),
  );
}

function register(username: string) {
  return request("/api/auth/register", "POST", "", {
    username,
    password,
    displayName: username,
  });
}

async function member(username: string) {
  const res = await register(username);
  assert.equal(res.status, 201);
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const { user } = (await res.json()) as { user: { id: string } };
  return {
    id: user.id,
    read: (id: string) => request("/api/profiles/" + id, "GET", cookie),
    edit: (data: unknown) => request("/api/profile", "PATCH", cookie, data),
  };
}

test("login changes require proof, preserve membership and reserve former names", async () => {
  const owner = await member("before_name");
  const other = await member("another");
  const membership = () =>
    db.all("SELECT * FROM list_members WHERE user_id=?", owner.id);
  const original = await membership();
  assert.equal(original.length, 1);
  for (const data of [
    { avatar: "AB" },
    { bio: "x".repeat(161) },
    { displayName: " " },
    { username: "x" },
    { id: other.id, bio: "overwrite" },
    {},
  ]) {
    assert.equal((await owner.edit(data)).status, 400);
  }
  for (const currentPassword of [undefined, "wrong-password"]) {
    assert.equal(
      (await owner.edit({ username: "after_name", currentPassword })).status,
      403,
    );
  }
  const rename = (username: string) => ({
    username,
    currentPassword: password,
  });
  assert.equal((await owner.edit(rename("ANOTHER"))).status, 409);
  const saved = await owner.edit(rename(" After_Name "));
  assert.equal(saved.status, 200);
  const { user } = (await saved.json()) as {
    user: { id: string; username: string };
  };
  assert.equal(user.id, owner.id);
  assert.equal(user.username, "after_name");
  assert.deepEqual(await membership(), original);
  const login = (username: string) =>
    request("/api/auth/login", "POST", "", { username, password });
  assert.equal((await login("before_name")).status, 401);
  assert.equal((await login("after_name")).status, 200);
  assert.equal((await register("BEFORE_NAME")).status, 409);
  assert.equal((await other.edit(rename("before_name"))).status, 409);
  assert.equal((await owner.edit(rename("before_name"))).status, 200);
});

test("profile cards follow current friendship and list access without disclosing private fields", async () => {
  const owner = await member("profile_owner");
  const peer = await member("profile_peer");
  const card = {
    id: owner.id,
    username: "profile_owner",
    displayName: "Alice",
    avatar: "🧑‍🍳",
    bio: "Hi",
  };
  const saved = await owner.edit({
    username: " PROFILE_OWNER ",
    displayName: " Alice ",
    avatar: card.avatar,
    bio: " Hi ",
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(await (await owner.read(owner.id)).json(), {
    profile: card,
  });
  assert.equal((await request("/api/profiles/" + owner.id, "GET")).status, 401);
  assert.equal(
    (await request("/api/profile", "PATCH", "", { bio: "x" })).status,
    401,
  );
  const read = () => peer.read(owner.id);
  assert.equal((await read()).status, 404);
  await db.run(
    "INSERT INTO friendships(requester_id,recipient_id) VALUES(?,?)",
    owner.id,
    peer.id,
  );
  assert.equal((await read()).status, 404);
  await db.run(
    "UPDATE friendships SET accepted_at=datetime('now') WHERE requester_id=?",
    owner.id,
  );
  assert.deepEqual(await (await read()).json(), { profile: card });
  await db.run("DELETE FROM friendships WHERE requester_id=?", owner.id);
  assert.equal((await read()).status, 404);
  await db.run(
    `INSERT INTO list_members(list_id,user_id,role,joined_at)
    SELECT id,?,'viewer',datetime('now') FROM lists WHERE owner_id=?`,
    peer.id,
    owner.id,
  );
  assert.deepEqual(await (await read()).json(), { profile: card });
  assert.equal((await owner.edit({ avatar: null })).status, 200);
  assert.deepEqual(await (await read()).json(), {
    profile: { ...card, avatar: null },
  });
  await db.run(
    "UPDATE lists SET archived_at=datetime('now') WHERE owner_id=?",
    owner.id,
  );
  assert.equal((await read()).status, 404);
});
