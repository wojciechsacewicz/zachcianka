import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import type { D1Database } from "@cloudflare/workers-types";
import { createTestMiniflare } from "./test-support/miniflare.js";

import { createApp } from "./app.js";
import { jpeg, nearCapJpeg, webp } from "./test-support/images.js";

const origin = "http://localhost:3000",
  redirect_uri = "http://localhost:3030/callback",
  resource = origin + "/mcp";
const mf = createTestMiniflare("mcp-media");
let app: ReturnType<typeof createApp>, client_id: string;
type Payload = Record<string, any>;

before(async () => {
  const db = await mf.getD1Database("DB"),
    folder = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(folder)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    for (const sql of readFileSync(new URL(name, folder), "utf8")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await db.prepare(sql).run();
  }
  app = createApp({ DB: db as unknown as D1Database });
  const response = await post("/oauth/register", {
    client_name: "Media tests",
    redirect_uris: [redirect_uri],
    token_endpoint_auth_method: "none",
  });
  client_id = ((await response.json()) as Payload).client_id;
});
after(() => mf.dispose());

function post(path: string, input: Payload) {
  return app(
    new Request(origin + path, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}
async function account(username: string) {
  const response = await post("/api/auth/register", {
    username,
    displayName: username,
    password: "Test-only-1234!",
    remember: true,
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  return async (scope = "lists:read lists:write") => {
    const code_verifier = crypto.randomUUID() + crypto.randomUUID();
    const code_challenge = createHash("sha256")
      .update(code_verifier)
      .digest("base64url");
    const approved = await app(
      new Request(origin + "/oauth/authorize", {
        method: "POST",
        headers: { origin, cookie },
        body: new URLSearchParams({
          client_id,
          redirect_uri,
          resource,
          response_type: "code",
          code_challenge,
          code_challenge_method: "S256",
          scope,
          decision: "approve",
        }),
      }),
    );
    assert.equal(approved.status, 303);
    const code = new URL(approved.headers.get("location")!).searchParams.get(
      "code",
    )!;
    const grant = await app(
      new Request(origin + "/oauth/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          client_id,
          redirect_uri,
          resource,
          code_verifier,
        }),
      }),
    );
    assert.equal(grant.status, 200);
    const token = ((await grant.json()) as Payload).access_token;
    return async (name: string, args: Payload = {}, failure?: RegExp) => {
      const method = name === "initialize" || name === "tools/list" ? name : "tools/call";
      const response = await app(
        new Request(resource, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-11-25",
            authorization: "Bearer " + token,
            origin: "https://chatgpt.com",
            "x-forwarded-host": "untrusted.example",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method,
            params: method === "tools/call" ? { name, arguments: args } : args,
          }),
        }),
      );
      assert.equal(response.status, 200);
      const raw = await response.text();
      const { result, error } = JSON.parse(
        raw
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6) ?? raw,
      );
      if (failure) {
        assert.ok(result?.isError || error, name + " should fail");
        assert.match(result?.content[0].text ?? error.message, failure);
        return;
      }
      assert.equal(error, undefined);
      if (method === "initialize") return result;
      if (method === "tools/list") return result.tools;
      const content = result.content[0];
      assert.ok(!result.isError, content.text);
      return content.type === "image" ? content : JSON.parse(content.text);
    };
  };
}

const rich = [{ type: "card", title: "Lamp", text: "Warm white" }];
const screenshot = (target: string, target_id: string) => ({
  target,
  target_id,
  attachment_id: crypto.randomUUID(),
  mime_type: "image/webp",
  data: Buffer.from(webp).toString("base64"),
});

test("OAuth MCP discovery and private screenshots round-trip on every list kind", async () => {
  const grant = await account("mediaowner"),
    call = await grant(),
    read = await grant("lists:read"),
    write = await grant("lists:write");
  const tools = await call("tools/list");
  assert.equal(
    tools.find((t: Payload) => t.name === "get_screenshot").annotations
      .readOnlyHint,
    true,
  );
  assert.equal(
    tools.find((t: Payload) => t.name === "add_screenshot").inputSchema
      .properties.data.maxLength,
    409600,
  );
  for (const kind of ["shopping", "checklist", "wishes"]) {
    const { id: list_id } = await call("create_list", { name: kind, kind });
    const args = {
      list_id,
      operation_id: crypto.randomUUID(),
      notify: false,
      items: [{ title: "Lamp", emoji: "💡", priority: 3, rich }],
    };
    const {
      items: [{ id: item_id }],
    } = await call("add_items", args);
    const replay = await call("add_items", args);
    assert.equal(replay.items[0].id, item_id);
    assert.equal(replay.app_url, origin + "/?item=" + item_id);
    const input = screenshot("item", item_id);
    if (kind === "shopping") {
      input.mime_type = "image/jpeg";
      input.data = Buffer.from(nearCapJpeg()).toString("base64");
      await read("add_screenshot", input, /lists:write/);
      await call(
        "add_items",
        { list_id, items: [{ title: "Bad", emoji: "💡", priority: 4 }] },
        /3/,
      );
    }
    const saved = await write("add_screenshot", input);
    assert.equal(saved.id, input.attachment_id);
    assert.deepEqual(await call("add_screenshot", input), saved);
    const detail = await read("get_item", { item_id });
    const { app_url, ...metadata } = saved;
    assert.equal(app_url, origin + "/?item=" + item_id);
    assert.equal(detail.app_url, app_url);
    assert.deepEqual(detail.attachments, [metadata]);
    assert.match(detail.note, /Warm white/);
    assert.match(detail.rich_content, /NoteCard/);
    const request = { target: "item", attachment_id: saved.id };
    await write("get_screenshot", request, /lists:read/);
    assert.deepEqual(await read("get_screenshot", request), {
      type: "image",
      mimeType: input.mime_type,
      data: input.data,
    });
    for (const result of [
      saved,
      detail,
      await read("get_list", { list_id }),
      await read("search_items", { list_id }),
    ]) {
      assert.ok(!JSON.stringify(result).includes(input.data));
      assert.ok(!JSON.stringify(result).includes('"bytes":'));
    }
    await call("update_item", { item_id, changes: { note: "**Updated**" } });
    assert.equal((await call("get_item", { item_id })).rich_content, null);
  }
});

test("OAuth MCP note and item images follow membership, roles and revocation", async () => {
  const owner = await (await account("mediacreator"))(),
    viewer = await (await account("mediaviewer"))();
  const { id: list_id } = await owner("create_list", {
    name: "Trip",
    kind: "checklist",
    shareWith: { username: "mediaviewer", role: "viewer" },
  });
  const [invite] = await viewer("list_invitations");
  await viewer("respond_to_invitation", {
    invitation_id: invite.id,
    accept: true,
  });
  const {
    people: [{ id: partner_id }],
  } = await owner("list_notes", { compact: true });
  const note = { title: "Trip", rich };
  const sticky = await owner("add_sticky_note", { list_id, note });
  const paired = await owner("create_shared_note", { partner_id, note });
  const {
    items: [item],
  } = await owner("add_items", {
    list_id,
    items: [{ title: "Bag", emoji: "🎒" }],
    notify: false,
  });
  const requests = [];
  for (const parent of [sticky, paired, item]) {
    const target = parent === item ? "item" : "note",
      input = screenshot(target, parent.id);
    if (parent === paired) await viewer("add_screenshot", input);
    else await viewer("add_screenshot", input, /cannot edit/i);
    const saved = await owner("add_screenshot", input);
    const request = { target, attachment_id: saved.id };
    requests.push({ request, input });
    assert.equal((await viewer("get_screenshot", request)).data, input.data);
    if (target === "note") {
      const detail = await viewer("get_note", { note_id: parent.id });
      const { app_url, ...metadata } = saved;
      assert.equal(app_url, origin + "/?note=" + parent.id);
      assert.equal(parent.app_url, app_url);
      assert.equal(detail.app_url, app_url);
      assert.deepEqual(detail.attachments, [metadata]);
      assert.match(detail.body, /Warm white/);
      assert.match(detail.rich_content, /NoteCard/);
    }
  }
  for (const compact of [false, true]) {
    const feed = await viewer("list_notes", { compact });
    assert.ok(!JSON.stringify(feed).includes(requests[0]!.input.data));
    assert.ok(!JSON.stringify(feed).includes('"bytes":'));
    if (!compact)
      assert.ok(feed.notes.every((n: Payload) => n.attachments.length === 1));
  }
  await owner("manage_list_access", {
    list_id,
    action: { type: "remove", user_id: partner_id },
  });
  for (const { request, input } of requests) {
    await viewer("get_screenshot", request, /not found/i);
    await viewer("add_screenshot", input, /not found/i);
  }
  await viewer("get_note", { note_id: paired.id }, /not shared/);
  await viewer("get_item", { item_id: item.id }, /not shared/);
  for (const [data, expected] of [
    ["https://example.org/a.webp", /base64/],
    ["data:image/webp;base64,AAAA", /base64/],
    [Buffer.from(jpeg).toString("base64"), /valid JPEG or WebP/],
    ["A".repeat(409604), /300 KiB/],
  ] as const)
    await owner(
      "add_screenshot",
      { ...screenshot("note", sticky.id), data },
      expected,
    );
  assert.equal(
    (await owner("get_note", { note_id: sticky.id })).attachments.length,
    1,
  );
});

test("OAuth guide is discoverable in both languages without extra list access", async () => {
  const grant = await account("guideuser");
  const call = await grant("notifications:send");
  const tools = await call("tools/list");
  const { instructions } = await call("initialize", {
    protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" },
  });
  assert.match(instructions, /get_app_guide/);
  assert.ok(instructions.includes("[Tutaj jest moja zmiana](exact url)"));
  const guide = tools.find((tool: Payload) => tool.name === "get_app_guide");
  assert.equal(guide.annotations.readOnlyHint, true);
  const overview = await call("get_app_guide");
  assert.deepEqual(overview.topics, guide.inputSchema.properties.topic.enum);
  assert.equal(overview.app_url, origin + "/");
  const people = await call("get_app_guide", {
    topic: "people", language: "pl", username: "@alex",
  });
  assert.equal(people.app_url, origin + "/?friend=alex");
  assert.match(people.steps[0], /Listy lub Ustawienia/);
  const groups = await call("get_app_guide", { topic: "groups", language: "en" });
  assert.equal(groups.app_url, origin + "/?view=people");
  assert.match(groups.limit, /private invitation templates/);
  const login = await call("get_app_guide", { topic: "login" });
  assert.equal(login.app_url, origin + "/login");
  await call("get_app_guide", { topic: "people", username: "//bad.example" }, /invalid|pattern/i);
  await call("list_lists", {}, /lists:read/);
});

test("MCP links follow moves and batches without expanding searches", async () => {
  const call = await (await account("linkowner"))();
  const first = await call("create_list", { name: "One", kind: "shopping" });
  const second = await call("create_list", { name: "Two", kind: "shopping" });
  const list_id = first.id;
  assert.equal(first.app_url, origin + "/?list=" + list_id);
  assert.equal((await call("get_list", { list_id })).app_url, first.app_url);
  assert.equal((await call("list_members", { list_id })).app_url, first.app_url + "&view=members");
  const added = await call("add_items", {
    list_id, notify: false,
    items: [{ title: "Milk", emoji: "🥛" }, { title: "Tea", emoji: "🍵" }],
  });
  assert.equal(added.app_url, first.app_url);
  const item_ids = added.items.map((item: Payload) => item.id);
  const item_id = item_ids[0];
  const itemUrl = origin + "/?item=" + item_id;
  assert.equal((await call("update_item", { item_id, changes: { priority: 3 } })).app_url, itemUrl);
  const moved = await call("move_items", { item_ids: [item_id], list_id: second.id });
  assert.equal(moved.app_url, second.app_url);
  const detail = await call("get_item", { item_id });
  assert.equal(detail.app_url, itemUrl);
  assert.equal(detail.list_id, second.id);
  const mixed = await call("update_items", { item_ids, changes: { priority: 1 } });
  assert.equal(mixed.app_url, origin + "/?view=lists");
  assert.deepEqual(mixed.item_ids, item_ids);
  for (const result of [added.items, await call("search_items"), await call("list_lists"), await call("list_notes", { compact: true })])
    assert.doesNotMatch(JSON.stringify(result), /app_url/);
  const deleted = await call("delete_items", { item_ids: [item_id] });
  assert.equal(deleted.app_url, second.app_url);
});

test("Only the recipient gets a notification link and the selected icon survives OAuth", async () => {
  const sender = await account("linksender"), recipient = await account("linkreader");
  const owner = await sender(), reader = await recipient();
  await owner("create_list", {
    name: "Shared", kind: "shopping", shareWith: { username: "linkreader", role: "editor" },
  });
  const [invitation] = await reader("list_invitations");
  await reader("respond_to_invitation", { invitation_id: invitation.id, accept: true });
  const send = await sender("notifications:send notifications:read");
  const read = await recipient("notifications:read");
  const [contact] = await send("list_notification_recipients");
  const profile = { topic: "profile", profile_id: contact.id };
  assert.equal((await send("get_app_guide", profile)).app_url, origin + "/?profile=" + contact.id);
  await owner("get_app_guide", profile, /notifications:send/);
  await send("get_app_guide", { ...profile, profile_id: crypto.randomUUID() }, /unavailable/);
  const input = {
    recipient_username: "linkreader", title: "Tea", message: "Ready?",
    icon: "coffee", redirect_url: "https://example.org/tea",
  };
  await send("send_notification", { ...input, icon: "invalid" }, /invalid/i);
  const sent = await send("send_notification", input);
  assert.equal(sent.app_url, undefined);
  const args = { notification_id: sent.id };
  await send("get_notification", args, /not found/i);
  for (const name of ["get_notification", "mark_notification_read"]) {
    const message = await read(name, args);
    assert.equal(message.app_url, origin + "/?notification=" + sent.id);
    assert.equal(message.icon, "coffee");
  }
  const custom = await send("send_notification", {
    ...input, icon: "custom",
    icon_image: { mime_type: "image/webp", data: Buffer.from(webp).toString("base64") }
  });
  const result = await read("get_notification", { notification_id: custom.id });
  assert.equal(result.icon, "custom");
  assert.doesNotMatch(JSON.stringify(result), /icon_image/);
  assert.doesNotMatch(JSON.stringify(await read("list_notifications")), /app_url/);
});
