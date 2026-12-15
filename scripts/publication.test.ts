import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the source archive gate rejects private data without echoing file contents", () => {
  const root = mkdtempSync(join(tmpdir(), "source-check-"));
  const web = join(root, "apps/web");
  const run = () =>
    Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "publication.ts"), root],
      { stdout: "pipe", stderr: "pipe" },
    );
  try {
    mkdirSync(web, { recursive: true });
    const config = join(web, "wrangler.jsonc");
    writeFileSync(
      config,
      JSON.stringify({
        d1_databases: [{ database_id: "00000000-0000-0000-0000-000000000001" }],
      }),
    );
    expect(run().exitCode).toBe(0);
    const marker = "do-not-print-fixture";
    for (const [name, value] of [
      ["README.md", ["", "home", marker, "project"].join("/")],
      ["app.ts", marker + "@" + "example.org"],
      ["state.sqlite", marker],
      ["settings.pem", marker],
      ["wrangler.production.jsonc", marker],
    ] as const) {
      const path = join(root, name);
      writeFileSync(path, value);
      const check = run();
      expect(check.exitCode).not.toBe(0);
      expect(check.stderr.toString()).not.toContain(marker);
      rmSync(path);
    }
    symlinkSync("../external", join(root, "link"));
    expect(run().exitCode).not.toBe(0);
    rmSync(join(root, "link"));
    writeFileSync(config, JSON.stringify({ account_id: marker }));
    expect(run().exitCode).not.toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
