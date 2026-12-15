#!/usr/bin/env bun
import {
  closeSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const web = join(import.meta.dir, "../apps/web");
const config = "wrangler.production.jsonc";

function hostname(value: string) {
  return (
    value.length <= 253 &&
    /^[a-z0-9.-]+$/i.test(value) &&
    /\.[a-z][a-z0-9-]*$/i.test(value) &&
    value
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

function validSubject(value: string) {
  if (/[\s\\]/.test(value)) return false;
  const mail = /^mailto:[^@/?#]+@(.+)$/.exec(value);
  if (mail) return hostname(mail[1]!);
  const url = URL.parse(value);
  return (
    value.startsWith("https://") &&
    url !== null &&
    hostname(url.hostname) &&
    !url.username &&
    !url.password
  );
}

function productionConfig() {
  const base = Bun.JSONC.parse(
    readFileSync(join(web, "wrangler.jsonc"), "utf8"),
  ) as {
    d1_databases: [{ database_id: string }];
    vars?: Record<string, string>;
  };
  const [database] = base.d1_databases;
  const {
    CLOUDFLARE_ACCOUNT_ID: account = "",
    ZACHCIANKA_DATABASE_ID: id = "",
    ZACHCIANKA_DOMAIN: domain = "",
    VAPID_SUBJECT,
  } = process.env;
  if (!/^[a-f0-9]{32}$/i.test(account) || /^0+$/.test(account))
    throw Error(
      "Set CLOUDFLARE_ACCOUNT_ID to a 32-digit hexadecimal account ID.",
    );
  if (
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
    id === database.database_id ||
    /^[0-]+$/.test(id)
  )
    throw Error("Set ZACHCIANKA_DATABASE_ID to the production D1 UUID.");
  if (!hostname(domain))
    throw Error(
      "Set ZACHCIANKA_DOMAIN to a hostname without scheme, port or path.",
    );
  const subject = VAPID_SUBJECT || `https://${domain}`;
  if (!validSubject(subject))
    throw Error("VAPID_SUBJECT must be an HTTPS URL or mailto address.");
  return {
    ...base,
    account_id: account,
    d1_databases: [{ ...database, database_id: id }],
    routes: [{ pattern: domain, custom_domain: true }],
    vars: { ...base.vars, VAPID_SUBJECT: subject },
  };
}

function run(args: string[]) {
  if (
    !args.length ||
    args.some((arg) => /^(?:-c|--(?:config|cwd)(?:=|$)|--$)/.test(arg))
  )
    throw Error(
      "Pass a Wrangler command without overriding the production config or working directory.",
    );
  const contents = JSON.stringify(productionConfig(), null, 2);
  const path = join(web, config);
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, contents);
    const result = Bun.spawnSync(
      [join(web, "node_modules/.bin/wrangler"), ...args, "--config", config],
      {
        cwd: web,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    return result.exitCode ?? 1;
  } finally {
    closeSync(fd);
    unlinkSync(path);
  }
}

if (import.meta.main) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
