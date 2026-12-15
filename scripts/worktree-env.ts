#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const DEFAULT_BASE_PORT = 14000;
const PORT_SPAN = 3000;
const MAX_PORT = 65535;
const FETCH_BAD_PORTS = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77,
  79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135,
  137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531,
  532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720,
  1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

export type WorktreeEnv = {
  worktreeId: string;
  port: number;
  stateDir: string;
};

function isLoopbackHostFree(hostname: string, port: number) {
  try {
    const server = Bun.listen({
      hostname,
      port,
      socket: { data() {} },
    });
    server.stop(true);
    return true;
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "";
    if (
      hostname === "::1" &&
      (code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT")
    ) {
      return true;
    }
    return false;
  }
}

function isPortAvailable(port: number) {
  if (port < 1024 || port > MAX_PORT || FETCH_BAD_PORTS.has(port)) return false;
  return (
    isLoopbackHostFree("127.0.0.1", port) && isLoopbackHostFree("::1", port)
  );
}

function findAvailablePort(startPort: number, maxAttempts = 200) {
  for (let offset = 0; offset < maxAttempts; offset++) {
    const candidate = startPort + offset;
    if (candidate > MAX_PORT) break;
    if (isPortAvailable(candidate)) return candidate;
  }
  throw new Error(`No available loopback port found near ${startPort}.`);
}

export function resolveWorktreeEnv(options?: {
  root?: string;
  basePort?: number;
}): WorktreeEnv {
  const root = resolve(options?.root ?? process.cwd());
  const basePort = options?.basePort ?? DEFAULT_BASE_PORT;
  const digest = createHash("sha256").update(root).digest();
  const worktreeId = digest.subarray(0, 6).toString("hex");
  const hashOffset = digest.readUInt32BE(0) % PORT_SPAN;
  const port = findAvailablePort(basePort + hashOffset);
  const stateDir = join(root, ".tmp", `worktree-${worktreeId}`);
  mkdirSync(stateDir, { recursive: true });
  return { worktreeId, port, stateDir };
}

function shellQuote(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function main() {
  const args = process.argv.slice(2);
  let json = false;
  let withPort = false;
  let basePort = DEFAULT_BASE_PORT;
  let execIndex = -1;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--base-port") {
      const next = args[++i];
      const parsed = Number(next);
      if (
        !Number.isInteger(parsed) ||
        parsed < 1024 ||
        parsed > MAX_PORT - PORT_SPAN
      ) {
        console.error(`Invalid --base-port value: ${next ?? ""}`);
        process.exit(2);
      }
      basePort = parsed;
    } else if (arg === "--with-port") {
      withPort = true;
    } else if (arg === "--exec") {
      execIndex = i + 1;
      if (args[execIndex] === "--") execIndex++;
      break;
    } else {
      console.error(
        "Usage: ./scripts/worktree-env [--json] [--base-port PORT] [--with-port] [--exec -- COMMAND...]",
      );
      process.exit(2);
    }
  }

  const root = resolve(import.meta.dir, "..");
  const env = resolveWorktreeEnv({ root, basePort });

  if (execIndex !== -1) {
    const command = args.slice(execIndex);
    if (!command.length) {
      console.error("Missing command after --exec.");
      process.exit(2);
    }
    const port = String(env.port);
    if (
      withPort &&
      !command.some((arg) => arg === "--port" || arg.startsWith("--port="))
    ) {
      command.push("--port", port);
    }
    const result = Bun.spawnSync(command, {
      stdout: "inherit",
      stderr: "inherit",
      stdin: "inherit",
      env: {
        ...process.env,
        PORT: port,
        ZACHCIANKA_E2E_PORT:
          process.env.ZACHCIANKA_E2E_PORT ??
          process.env.E2E_PORT ??
          process.env.PLAYWRIGHT_WEB_PORT ??
          port,
        WORKTREE_ID: env.worktreeId,
        WORKTREE_STATE_DIR: env.stateDir,
      },
    });
    process.exit(result.exitCode);
  }

  if (json) {
    console.log(JSON.stringify(env));
    return;
  }

  console.log(`export PORT=${env.port}`);
  console.log(`export WORKTREE_ID=${shellQuote(env.worktreeId)}`);
  console.log(`export WORKTREE_STATE_DIR=${shellQuote(env.stateDir)}`);
}

if (import.meta.main) {
  main();
}
