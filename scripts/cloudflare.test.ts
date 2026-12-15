import { afterAll, expect, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "cloudflare-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const web = join(root, "apps/web");
const generated = join(web, "wrangler.production.jsonc");
mkdirSync(join(root, "scripts"));
mkdirSync(join(web, "node_modules/.bin"), { recursive: true });
copyFileSync(
  join(import.meta.dir, "cloudflare.ts"),
  join(root, "scripts/cloudflare.ts"),
);
copyFileSync(
  join(import.meta.dir, "../apps/web/wrangler.jsonc"),
  join(web, "wrangler.jsonc"),
);
writeFileSync(
  join(web, "node_modules/.bin/wrangler"),
  `#!/bin/sh
echo "$@" >&2
cat wrangler.production.jsonc
exit "$STATUS"
`,
  { mode: 0o700 },
);

const env = {
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  ZACHCIANKA_DATABASE_ID: "11111111-2222-4333-8444-555555555555",
  ZACHCIANKA_DOMAIN: "lists.example.test",
};

function run(overrides: Record<string, string>, args = ["deploy"]) {
  const result = Bun.spawnSync(
    [process.execPath, "scripts/cloudflare.ts", ...args],
    {
      cwd: root,
      env: { PATH: "/usr/bin:/bin", STATUS: "0", ...env, ...overrides },
    },
  );
  expect(existsSync(generated)).toBe(false);
  return {
    status: result.exitCode,
    output: result.stdout.toString(),
    error: result.stderr.toString(),
  };
}

test("deploy uses the production binding and hostname without copying credentials", () => {
  const result = run({
    CLOUDFLARE_API_TOKEN: "dummy-token",
    VAPID_SUBJECT: "",
  });
  expect(result.status).toBe(0);
  expect(result.error.trim()).toBe("deploy --config wrangler.production.jsonc");
  expect(result.output).not.toContain("dummy-token");
  expect(JSON.parse(result.output)).toMatchObject({
    name: "zachcianka-app",
    account_id: env.CLOUDFLARE_ACCOUNT_ID,
    d1_databases: [
      {
        binding: "DB",
        database_name: "zachcianka-prod",
        database_id: env.ZACHCIANKA_DATABASE_ID,
        migrations_dir: "../api/migrations",
      },
    ],
    routes: [{ pattern: env.ZACHCIANKA_DOMAIN, custom_domain: true }],
    vars: { VAPID_SUBJECT: "https://lists.example.test" },
  });
});

test("remote migrations propagate failure and clean up", () => {
  const subject = "mailto:push@example.test";
  const result = run({ VAPID_SUBJECT: subject, STATUS: "7" }, [
    "d1",
    "migrations",
    "apply",
    "DB",
    "--remote",
  ]);
  expect(result.status).toBe(7);
  expect(result.error.trim()).toBe(
    "d1 migrations apply DB --remote --config wrangler.production.jsonc",
  );
  expect(JSON.parse(result.output).vars.VAPID_SUBJECT).toBe(subject);
});

for (const [key, values] of Object.entries({
  CLOUDFLARE_ACCOUNT_ID: ["", "g".repeat(32)],
  ZACHCIANKA_DATABASE_ID: ["", "bad", "00000000-0000-0000-0000-000000000001"],
  ZACHCIANKA_DOMAIN: [
    "",
    "https://example.test",
    "example.test/path",
    "*.example.test",
    "example.test:443",
    "127.0.0.1",
    "user@example.test",
    "a..test",
    "-a.test",
  ],
  VAPID_SUBJECT: ["http://example.test", "mailto:", "invalid"],
})) {
  test.each(values)(`rejects ${key}=%s before invoking Wrangler`, (value) => {
    const result = run({ [key]: value });
    expect(result.status).toBe(1);
    expect(result.error).toContain(key);
    expect(result.output).toBe("");
  });
}

test.each(["--config=wrangler.jsonc", "-c", "--cwd", "--"])(
  "rejects %s overrides",
  (flag) => {
    const result = run({}, ["deploy", flag]);
    expect(result.status).toBe(1);
    expect(result.output).toBe("");
  },
);
