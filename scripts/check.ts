#!/usr/bin/env bun
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";

import { secretPatterns } from "./secrets";

const jsDirective = String.raw`^(?://\s*@ts-(?:expect-error|ignore|check|nocheck)\b|///\s*<reference\s+(?:types|path|lib|no-default-lib)\s*=|(?:/\*|//)\s*(?:eslint|oxlint)-(?:enable|disable(?:-line|-next-line)?)\b|(?:/\*|//)\s*biome-ignore(?:-all|-start|-end)?\s+\S|(?:/\*|//)\s*prettier-ignore(?:-start|-end)?\b)`;
const license = String.raw`(?im)^[ \t]*(?://[/!]?|/\*[*!]?|\*|#)?[ \t]*(?:SPDX-(?:License-Identifier|FileCopyrightText):|@license\b|Copyright\s+(?:\(c\)\s*|©\s*)?\d{4}\b)`;
const secretSkipNames = new Set([
  "bun.lock",
  "bun.lockb",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "uv.lock",
]);
const argChunkSize = 256;
const maxSecretScanBytes = 1_048_576;
const maxAgentsMdBytes = 1500;
const foreignJsLockfiles = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
]);

const scriptRule = JSON.stringify({
  id: "no-comments-typescript",
  language: "typescript",
  severity: "error",
  message: "Express intent in names, types, or tests",
  rule: {
    kind: "comment",
    not: { any: [{ regex: license }, { regex: jsDirective }] },
  },
});

const setupWaitTimeoutMs = 180_000;
function isProcessAlive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "EPERM"
    );
  }
}

async function waitForWorktreeSetup() {
  const marker = ".t3/setup-running";
  const deadline = Date.now() + setupWaitTimeoutMs;
  while (existsSync(marker)) {
    const pid = Number(readFileSync(marker, "utf8").trim());
    if (!isProcessAlive(pid)) break;
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for worktree setup to finish.");
    }
    await Bun.sleep(100);
  }
  if (existsSync(".t3/setup-failed"))
    throw new Error(
      "Worktree setup failed. Run ./scripts/setup-worktree again.",
    );
}

const bun = process.execPath;
const warnings = new Set<string>();
const errors: string[] = [];

async function run(command: string[]) {
  try {
    const proc = Bun.spawn(command, {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, status] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    const output = (stdout + stderr).trim();
    if (status) {
      errors.push(output || `${command[0]} exited ${status}`);
      return false;
    }
    for (const notice of output.matchAll(
      /^[ \t]*(?:warn(?:ing)?(?:\[.*?\])?:|⚠).*?(?:\r?\n[ \t]*(?:at |--> ).*)?$/gim,
    )) {
      warnings.add(notice[0].trim());
    }
    return true;
  } catch (error) {
    errors.push(String(error));
    return false;
  }
}

async function batch(paths: string[], ...command: string[]) {
  const jobs = [];
  for (let i = 0; i < paths.length; i += argChunkSize) {
    jobs.push(run([...command, "--", ...paths.slice(i, i + argChunkSize)]));
  }
  await Promise.all(jobs);
}

function tryGit(...args: string[]) {
  const { stdout, exitCode } = Bun.spawnSync(["git", ...args], {
    stderr: "pipe",
  });
  if (exitCode !== 0) return undefined;
  return stdout.toString().trim() || undefined;
}

function gitPaths(...args: string[]) {
  const { stdout, exitCode } = Bun.spawnSync(["git", ...args], {
    stderr: "inherit",
  });
  if (exitCode !== 0) process.exit(exitCode);
  return stdout.toString().split("\0").filter(Boolean);
}

function allPaths() {
  return gitPaths(
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "-z",
  );
}

function localEdits() {
  return gitPaths(
    "status",
    "--porcelain=v1",
    "--no-renames",
    "--untracked-files=all",
    "-z",
  ).map((entry) => entry.slice(3));
}

function defaultBranchMergeBase() {
  const head = tryGit("rev-parse", "--verify", "--quiet", "HEAD");
  if (!head) return undefined;
  const candidates = [
    tryGit("symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"),
    "refs/remotes/origin/main",
    "refs/remotes/origin/master",
    "refs/heads/main",
    "refs/heads/master",
  ].filter((ref): ref is string => Boolean(ref));
  for (const ref of candidates) {
    const mergeBase = tryGit("merge-base", ref, "HEAD");
    if (mergeBase) return mergeBase === head ? undefined : mergeBase;
  }
  return undefined;
}

function checkFiles(files: string[]) {
  for (const path of files) {
    if (foreignJsLockfiles.has(basename(path)) && existsSync("package.json"))
      errors.push(
        `${path}: error[bun-toolchain]: Use bun install and commit bun.lock`,
      );
    if (path === "AGENTS.md" && statSync(path).size > maxAgentsMdBytes)
      errors.push(
        `AGENTS.md: error[context-budget]: Exceeds ${maxAgentsMdBytes} bytes. Move setup details to docs/setup.md`,
      );
    if (secretSkipNames.has(basename(path))) continue;
    const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    if (size === 0 || size > maxSecretScanBytes) continue;
    const raw = readFileSync(path);
    if (raw.subarray(0, 8192).includes(0)) continue;
    const lines = raw.toString("utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      for (const rule of secretPatterns) {
        if (rule.pattern.test(line)) {
          errors.push(
            `${path}:${i + 1}: error[secret-${rule.id}]: Possible secret detected; remove or move it to an untracked env file`,
          );
        }
      }
    }
  }
}

async function main() {
  process.chdir(resolve(import.meta.dir, ".."));

  await waitForWorktreeSetup();
  const {
    values: { changed, worktree, since, candidate, fix },
  } = parseArgs({
    options: {
      changed: { type: "boolean" },
      worktree: { type: "boolean" },
      since: { type: "string" },
      candidate: { type: "string" },
      fix: { type: "boolean" },
    },
  });
  if (
    [changed, worktree, since !== undefined, candidate !== undefined].filter(
      Boolean,
    ).length > 1
  ) {
    throw new Error("Choose one change selection mode");
  }
  if (fix && (since !== undefined || candidate !== undefined))
    throw new Error("Cannot fix committed changes");

  const local = worktree || changed || fix;
  const edits = local ? localEdits() : [];
  const base =
    since ??
    candidate ??
    (worktree && !edits.length && !fix ? defaultBranchMergeBase() : undefined);
  const names =
    base !== undefined
      ? gitPaths(
          "diff",
          "--name-only",
          "--no-renames",
          "-z",
          "--end-of-options",
          base,
          "HEAD",
          "--",
        )
      : local
        ? edits
        : allPaths();
  if (local && !names.length) {
    console.log("No changes to check.");
    return;
  }
  const full =
    !changed &&
    ((!local && base === undefined) ||
      names.some((path) => !/\.mdx?$/i.test(path)));
  const regular = (path: string) =>
    lstatSync(path, { throwIfNoEntry: false })?.isFile();
  const files = [...new Set(full ? allPaths() : names)].filter(regular);
  const lint = [
    "node_modules/.bin/oxlint",
    "-D",
    "no-unused-vars",
    "-D",
    "eqeqeq",
  ];
  const isScript = (path: string) =>
    path.startsWith("scripts/") && path.endsWith(".ts");
  const scripts = files.filter(isScript);
  checkFiles(files);
  if (!errors.length && fix) {
    const targets = edits.filter(isScript).filter(regular);
    await batch(targets, ...lint, "--fix");
    await batch(targets, bun, "fmt", "--no-script");
  }
  if (!errors.length) {
    const tasks: Promise<unknown>[] = [
      batch(
        scripts,
        "node_modules/.bin/ast-grep",
        "scan",
        "--report-style",
        "short",
        "--inline-rules",
        scriptRule,
      ),
      batch(scripts, bun, "fmt", "--no-script", "--check"),
    ];
    if (full) {
      for (const command of ["lint", "typecheck", "knip:check"])
        tasks.push(run([bun, "run", command]));
    } else {
      tasks.push(batch(scripts, ...lint));
    }
    await Promise.all(tasks);
  }
  if (full && !errors.length && (await run([bun, "run", "test"]))) {
    await run([bun, "run", "build"]);
  }
  for (const message of new Set([...warnings, ...errors]))
    console.error(message);
  const elapsed = Math.round(performance.now());
  const notices = warnings.size
    ? ` · ${warnings.size} warning${warnings.size === 1 ? "" : "s"}`
    : "";
  console.log(
    `Check ${errors.length ? "failed" : "passed"} · ${files.length} file${files.length === 1 ? "" : "s"}${notices} · ${elapsed}ms`,
  );
  if (errors.length) process.exitCode = 1;
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
