#!/usr/bin/env bun
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const worktree = resolve(import.meta.dir, "..");
const markerDir = join(worktree, ".t3");
const runningMarker = join(markerDir, "setup-running");
const doneMarker = join(markerDir, "setup-done");
const failedMarker = join(markerDir, "setup-failed");

async function main() {
  rmSync(doneMarker, { force: true });
  rmSync(failedMarker, { force: true });
  mkdirSync(markerDir, { recursive: true });
  writeFileSync(runningMarker, `${process.pid}\n`);

  let activeChild: ReturnType<typeof Bun.spawn> | undefined;
  let failureMessage = "";
  let finalized = false;

  const finalize = (code: number) => {
    if (finalized) return;
    finalized = true;
    if (code === 0) {
      writeFileSync(doneMarker, "");
    } else {
      writeFileSync(
        failedMarker,
        `Setup exited with code ${code}.\n${failureMessage}\n`,
      );
    }
    rmSync(runningMarker, { force: true });
  };

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      failureMessage = `Cancelled by ${signal}.`;
      activeChild?.kill(signal);
      finalize(1);
      process.exit(1);
    });
  }

  try {
    process.chdir(worktree);
    const installArgs = [
      process.execPath,
      "install",
      "--frozen-lockfile",
      "--prefer-offline",
    ];
    activeChild = Bun.spawn(installArgs, {
      cwd: worktree,
      stdout: "inherit",
      stderr: "inherit",
    });
    const exitCode = await activeChild.exited;
    activeChild = undefined;
    if (exitCode !== 0) {
      failureMessage = `Install command failed: ${installArgs.join(" ")}`;
      finalize(exitCode);
      process.exit(exitCode);
    }
    finalize(0);
  } catch (error) {
    failureMessage =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    finalize(1);
    console.error(failureMessage);
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
