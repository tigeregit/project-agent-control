import { spawn, spawnSync, type ChildProcess, type SpawnOptions } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const WINDOWS = process.platform === "win32";

export interface ResolvedCommand {
  command: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
}

function pathEntries(): string[] {
  const raw = process.env.PATH ?? process.env.Path ?? "";
  return raw.split(path.delimiter).filter(Boolean);
}

function windowsExtensions(): string[] {
  const pathext = process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM";
  return pathext.split(";").filter(Boolean);
}

export function resolveExecutable(name: string): string | null {
  if (!name) return null;
  if (path.isAbsolute(name) || name.includes("/") || name.includes("\\")) {
    if (fs.existsSync(name)) return path.resolve(name);
    if (WINDOWS) {
      for (const ext of windowsExtensions()) {
        const candidate = name + ext;
        if (fs.existsSync(candidate)) return path.resolve(candidate);
      }
    }
    return null;
  }
  for (const dir of pathEntries()) {
    const base = path.join(dir, name);
    if (WINDOWS) {
      // Prefer PATHEXT matches so Unix shims named `npm` / `npx` are not spawned.
      for (const ext of windowsExtensions()) {
        const candidate = base + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
    }
    if (fs.existsSync(base) && fs.statSync(base).isFile()) {
      if (WINDOWS) {
        const ext = path.extname(base).toUpperCase();
        const allowed = windowsExtensions().map((item) => item.toUpperCase());
        if (!allowed.includes(ext)) {
          continue;
        }
      }
      return base;
    }
  }
  return null;
}

export function commandExists(name: string): boolean {
  return resolveExecutable(name) !== null;
}

/**
 * Prepare a spawn invocation that works for Unix binaries and Windows .cmd/.exe shims.
 */
export function prepareSpawn(command: string, args: string[]): ResolvedCommand {
  const resolved = resolveExecutable(command) ?? command;
  if (WINDOWS) {
    const lower = resolved.toLowerCase();
    if (lower.endsWith(".cmd") || lower.endsWith(".bat")) {
      const comspec = process.env.ComSpec || "cmd.exe";
      return {
        command: comspec,
        args: ["/d", "/s", "/c", resolved, ...args],
      };
    }
  }
  return { command: resolved, args };
}

export interface RunResult {
  pid: number | null;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  input?: string;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  detached?: boolean;
}

export function spawnPrepared(
  command: string,
  args: string[],
  options: SpawnOptions = {},
): ChildProcess {
  const prepared = prepareSpawn(command, args);
  const detached = options.detached ?? !WINDOWS;
  return spawn(prepared.command, prepared.args, {
    ...options,
    detached,
    windowsHide: true,
    stdio: options.stdio ?? ["pipe", "pipe", "pipe"],
    shell: false,
  });
}

export async function runCommand(
  command: string,
  args: string[],
  options: RunOptions = {},
): Promise<RunResult> {
  return await new Promise((resolve, reject) => {
    const child = spawnPrepared(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      detached: options.detached ?? !WINDOWS,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer =
      options.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            if (child.pid) {
              void killProcessTree(child.pid);
            }
          }, options.timeoutMs)
        : null;

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
      options.onStdout?.(chunk);
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      options.onStderr?.(chunk);
    });
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    } else {
      child.stdin?.end();
    }
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode, signal) => {
      if (timer) clearTimeout(timer);
      resolve({
        pid: child.pid ?? null,
        exitCode,
        signal,
        stdout,
        stderr,
        timedOut,
      });
    });
  });
}

export async function killProcessTree(pid: number): Promise<void> {
  if (!pid || pid <= 0) return;
  if (WINDOWS) {
    spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], {
      windowsHide: true,
      stdio: "ignore",
    });
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      return;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}

export function isPidAlive(pid: number | null | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
