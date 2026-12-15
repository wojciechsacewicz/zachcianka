import { createReadStream, lstatSync, readdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

import { secretPatterns } from "./secrets";

const roots = new Set([
  process.cwd(),
  resolve(import.meta.dir, ".."),
  homedir(),
  tmpdir(),
  "/Users",
  "/home",
  "/private/var/folders",
  "/private/tmp",
  "/Volumes",
  "/builds",
  "/__w",
  "/github/workspace",
]);
const prefixes = [...roots]
  .map((root) => root.replaceAll("\\", "/").replace(/\/+$/, ""))
  .filter(Boolean)
  .map((root) => root + "/");
const overlap =
  Math.max(256, ...prefixes.map((prefix) => Buffer.byteLength(prefix))) * 2 + 8;

const emscriptenVirtualHome = "/home/web_user";

function containsPath(text: string) {
  const normalized = text
    .replaceAll("\\", "/")
    .replaceAll(emscriptenVirtualHome, "");
  return (
    /[a-z]:\/(?:users|documents and settings|build|work|a|agent)\//i.test(
      normalized,
    ) ||
    /(?<![\w/])(?:[a-z]:\/|\/(?:root|tmp|var\/tmp)\/)[\w. -]+\/[\w.-]/i.test(
      normalized,
    ) ||
    prefixes.some((prefix) => normalized.includes(prefix))
  );
}

async function scan(path: string) {
  let tail = Buffer.alloc(0);
  for await (const chunk of createReadStream(path)) {
    const data = Buffer.concat([tail, chunk]);
    for (const text of [
      data.toString("utf8"),
      data.toString("utf16le"),
      data.toString("utf16le", 1),
    ]) {
      if (containsPath(text))
        throw new Error(
          "embedded machine path detected. Remap build paths, rebuild and rescan.",
        );
      if (secretPatterns.some(({ pattern }) => pattern.test(text)))
        throw new Error(
          "possible secret detected. Remove credentials, rebuild and rescan.",
        );
    }
    tail = data.subarray(-overlap);
  }
}

let count = 0;
async function check(path: string) {
  try {
    const info = lstatSync(path);
    if (info.isDirectory()) {
      const entries = readdirSync(path);
      if (!entries.length) throw new Error("empty release directory");
      for (const entry of entries) await check(join(path, entry));
      return;
    }
    if (!info.isFile() || !info.size)
      throw new Error("expected a nonempty regular file");
    await scan(path);
    count++;
  } catch (error) {
    const reason =
      error instanceof Error && !("code" in error)
        ? error.message
        : "cannot read binary";
    console.error(`${basename(path)} failed the release check. ${reason}`);
    process.exitCode = 1;
  }
}

const targets = process.argv.slice(2);
if (!targets.length) {
  console.error("Usage: bun run check:release <file-or-directory> ...");
  process.exitCode = 2;
}
for (const target of targets) await check(target);
if (!process.exitCode)
  console.log(`Release scan passed · ${count} file${count === 1 ? "" : "s"}`);
