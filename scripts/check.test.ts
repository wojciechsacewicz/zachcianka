import { expect, setDefaultTimeout, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
setDefaultTimeout(20_000);

type Fixture = {
  dir: string;
  exec: (
    cmd: string[],
    env?: Record<string, string | undefined>,
  ) => Promise<{ exitCode: number; output: string }>;
  write: (name: string, text: string) => void;
};

async function withProject(fn: (ctx: Fixture) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "preset test "));
  try {
    mkdirSync(join(dir, "scripts"));
    for (const path of [
      "scripts/check.ts",
      "scripts/secrets.ts",
      "scripts/check-release.ts",
      "scripts/setup-worktree.ts",
      "scripts/worktree-env.ts",
      "package.json",
      "tsconfig.json",
      "bunfig.toml",
      "knip.json",
    ]) {
      copyFileSync(join(root, path), join(dir, path));
    }
    symlinkSync("check.ts", join(dir, "scripts/check"));
    symlinkSync("setup-worktree.ts", join(dir, "scripts/setup-worktree"));
    symlinkSync("worktree-env.ts", join(dir, "scripts/worktree-env"));
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
    writeFileSync(join(dir, ".gitignore"), "node_modules\n.tmp/\n.t3/\n");

    const exec = async (
      cmd: string[],
      env?: Record<string, string | undefined>,
    ) => {
      const proc = Bun.spawn(cmd, {
        cwd: dir,
        env: env ? { ...process.env, ...env } : undefined,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { exitCode, output: stdout + stderr };
    };

    const write = (name: string, text: string) => {
      const target = join(dir, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    };

    expect((await exec(["git", "init", "-q", "-b", "main"])).exitCode).toBe(0);
    await fn({ dir, exec, write });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("check enforces script quality and scans all project areas without printing secrets", () =>
  withProject(async ({ dir, exec, write }) => {
    write(
      "apps/web/sample.ts",
      "// legacy explanation\nexport const sample=1\n",
    );
    write("scripts/feature.ts", "// ordinary explanation\n");
    const comment = await exec(["./scripts/check", "--changed"]);
    expect(comment.exitCode).not.toBe(0);
    expect(comment.output).toContain("no-comments-typescript");
    write(
      "scripts/feature.ts",
      "/* @license MIT */\nexport const feature = 1;\n",
    );
    write("scripts/messy.ts", "export const messy=1\n");
    const unformatted = await exec(["./scripts/check", "--changed"]);
    expect(unformatted.exitCode).not.toBe(0);
    expect(unformatted.output).toContain("scripts/messy.ts");
    write("scripts/messy.ts", "export const messy = 1;\n");
    expect((await exec(["./scripts/check", "--changed"])).exitCode).toBe(0);

    write(
      "scripts/lint-bad.ts",
      "export function bad(a: number, b: number) {\n  const unused = 1;\n  return a == b;\n}\n",
    );
    const linted = await exec(["./scripts/check", "--changed"]);
    expect(linted.exitCode).not.toBe(0);
    expect(linted.output).toContain("no-unused-vars");
    expect(linted.output).toContain("eqeqeq");

    write(
      "scripts/lint-bad.ts",
      "// eslint-disable-next-line eqeqeq\nexport const same = (a: number, b: number) => a == b;\n",
    );
    expect((await exec(["./scripts/check", "--changed"])).exitCode).toBe(0);

    const fakeToken = `ghp_${"a".repeat(36)}`;
    write("apps/api/leak.ts", `export const token = "${fakeToken}";\n`);
    const leaked = await exec(["./scripts/check", "--changed"]);
    expect(leaked.exitCode).not.toBe(0);
    expect(leaked.output).toContain("secret-github-token");
    write(
      "apps/api/leak.ts",
      'export const token = process.env.TOKEN ?? "";\n',
    );

    expect(leaked.output).not.toContain(fakeToken);
    write("package-lock.json", "{}\n");
    const foreignLock = await exec(["./scripts/check", "--changed"]);
    expect(foreignLock.exitCode).not.toBe(0);
    expect(foreignLock.output).toContain("bun-toolchain");
    rmSync(join(dir, "package-lock.json"));

    write("AGENTS.md", `${"a".repeat(2050)}\n`);
    const bloated = await exec(["./scripts/check", "--changed"]);
    expect(bloated.exitCode).not.toBe(0);
    expect(bloated.output).toContain("context-budget");
    write("AGENTS.md", "# Rules\n");
  }));

test("worktree-env isolates ports and state dirs", () =>
  withProject(async ({ exec }) => {
    const first = await exec(["./scripts/worktree-env", "--json"]);
    expect(first.exitCode).toBe(0);
    const parsed = JSON.parse(first.output) as {
      worktreeId: string;
      port: number;
      stateDir: string;
    };
    expect(parsed.worktreeId).toMatch(/^[0-9a-f]{12}$/);
    expect(parsed.port).toBeGreaterThanOrEqual(14000);
    expect(parsed.stateDir).toContain(parsed.worktreeId);

    const blocker = Bun.listen({
      hostname: "127.0.0.1",
      port: parsed.port,
      socket: { data() {} },
    });
    try {
      const second = await exec(["./scripts/worktree-env", "--json"]);
      expect(second.exitCode).toBe(0);
      const parsedSecond = JSON.parse(second.output) as { port: number };
      expect(parsedSecond.port).not.toBe(parsed.port);
    } finally {
      blocker.stop(true);
    }

    const injected = await exec([
      "./scripts/worktree-env",
      "--exec",
      "--",
      process.execPath,
      "-e",
      'console.log(process.env.PORT + ":" + process.env.WORKTREE_ID)',
    ]);
    expect(injected.exitCode).toBe(0);
    expect(injected.output.trim()).toContain(`:${parsed.worktreeId}`);
  }));

test("release scan flags machine paths and secrets without printing them", () =>
  withProject(async ({ dir, exec, write }) => {
    const scan = () =>
      exec([process.execPath, "scripts/check-release.ts", "release"]);
    write("release/app", 'portable "/home/web_user"');
    expect((await scan()).exitCode).toBe(0);
    write("release/app", join(dir, "source.ts"));
    const path = await scan();
    expect(path.exitCode).not.toBe(0);
    expect(path.output).toContain("embedded machine path");
    expect(path.output).not.toContain(dir);
    const token = `ghp_${"a".repeat(36)}`;
    write("release/app", " ".repeat(65530) + token);
    const leak = await scan();
    expect(leak.exitCode).not.toBe(0);
    expect(leak.output).toContain("possible secret");
    expect(leak.output).not.toContain(token);
  }));

test("fix formats only script edits and leaves the index alone", () =>
  withProject(async ({ dir, exec, write }) => {
    write("scripts/feature.ts", "export const example=1");
    write("apps/web/page.ts", "export const page=1");
    expect(
      (await exec(["./scripts/check", "--fix", "--changed"])).exitCode,
    ).toBe(0);
    expect(await Bun.file(join(dir, "scripts/feature.ts")).text()).toBe(
      "export const example = 1;\n",
    );
    expect(await Bun.file(join(dir, "apps/web/page.ts")).text()).toBe(
      "export const page=1",
    );
    expect(
      (await exec(["git", "diff", "--cached", "--name-only"])).output,
    ).toBe("");
  }));

test("port injection keeps explicit server and browser test overrides", () =>
  withProject(async ({ exec, write }) => {
    write(
      "args.ts",
      "console.log(JSON.stringify([process.env.PORT, process.env.ZACHCIANKA_E2E_PORT, ...process.argv.slice(2)]));",
    );
    const run = async (...args: string[]) => {
      const result = await exec(
        [
          "./scripts/worktree-env",
          "--with-port",
          "--exec",
          "--",
          process.execPath,
          "args.ts",
          ...args,
        ],
        { ZACHCIANKA_E2E_PORT: "3217" },
      );
      expect(result.exitCode).toBe(0);
      return JSON.parse(result.output);
    };
    const generated = await run();
    expect(generated).toEqual([generated[0], "3217", "--port", generated[0]]);
    for (const args of [["--port", "3333"], ["--port=3333"]]) {
      expect((await run(...args)).slice(1)).toEqual(["3217", ...args]);
    }
  }));

test("full verification runs workspace checks and stops before packaging when tests fail", () =>
  withProject(async ({ dir, exec, write }) => {
    const scripts = Object.fromEntries(
      ["lint", "typecheck", "knip:check", "test", "build"].map((name) => [
        name,
        `echo ${name} >> steps${name === "test" ? " && exit 1" : ""}`,
      ]),
    );
    write("package.json", JSON.stringify({ private: true, scripts }));
    const result = await exec(["./scripts/check"]);
    expect(result.exitCode).toBe(1);
    const steps = (await Bun.file(join(dir, "steps")).text())
      .trim()
      .split("\n");
    expect(steps.pop()).toBe("test");
    expect(steps.sort()).toEqual(["knip:check", "lint", "typecheck"]);
  }));
