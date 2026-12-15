import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

import { secretPatterns } from "./secrets";

const privateName =
  /^(?:\.git|\.env(?:\..*)?|\.dev\.vars(?:\..*)?|\.wrangler|\.t3|\.tmp|node_modules|TARGET\.md|wrangler\.production\.jsonc|secrets|test-results|playwright-report|coverage|dist|\.ssh|\.idea|\.vscode|.*\.(?:key|pem|pfx|p12|log|har|db|sqlite3?|dump|trace)(?:-.*)?)$/i;
const localPath =
  /(?:\/(?:home|Users|private\/var\/folders)\/[^\s/"']+\/|[A-Za-z]:\\Users\\[^\s\\]+\\|t3-thread:\/\/|node:delegated-task:[a-z])/;
const email =
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.(?:com|org|io|dev|net|pl|cz|me)\b/i;

function inspect(root: string) {
  let checked = 0;
  const issues = new Set<string>();
  function visit(path: string) {
    const name = relative(root, path);
    if (
      privateName.test(basename(path)) &&
      ![".env.example", ".dev.vars.example"].includes(basename(path))
    ) {
      issues.add(name + " (local file)");
      return;
    }
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      const expected = /^scripts\/[a-z-]+$/.test(name)
        ? basename(name) + ".ts"
        : null;
      if (readlinkSync(path) !== expected)
        issues.add(name + " (unexpected symlink)");
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path)) visit(join(path, entry));
      return;
    }
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) {
      issues.add(name + " (unreviewed size or type)");
      return;
    }
    checked++;
    const data = readFileSync(path);
    if (data.includes(0)) {
      if (
        !/^(?:apps\/web\/public|docs\/screenshots)\//.test(name) ||
        !name.endsWith(".png") ||
        !data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ||
        /(?:eXIf|tEXt|iTXt|zTXt)/.test(data.toString("latin1"))
      )
        issues.add(name + " (unexpected binary or image metadata)");
      return;
    }
    const text = data.toString("utf8");
    if (
      localPath.test(text) ||
      email.test(text) ||
      secretPatterns.some((rule) => rule.pattern.test(text))
    )
      issues.add(name + " (path, contact or credential)");
    if (name === "apps/web/wrangler.jsonc") {
      const config = Bun.JSONC.parse(text) as {
        account_id?: unknown;
        routes?: unknown;
        vars?: unknown;
        d1_databases?: { database_id?: string }[];
      };
      if (
        config.account_id ||
        config.routes ||
        config.vars ||
        config.d1_databases?.length !== 1 ||
        config.d1_databases[0]?.database_id !==
          "00000000-0000-0000-0000-000000000001"
      )
        issues.add(name + " (deployment configuration)");
    }
  }
  for (const entry of readdirSync(root)) visit(join(root, entry));
  if (!checked || !lstatSync(join(root, "apps/web/wrangler.jsonc")).isFile())
    throw Error("Incomplete source tree");
  if (issues.size) throw Error([...issues].sort().join("\n"));
  return checked;
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) throw Error("Pass the directory of an extracted Git archive");
  console.log(`Publication checks passed for ${inspect(resolve(path))} files.`);
}
