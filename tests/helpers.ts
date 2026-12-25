import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

function findRepoRoot(start: string): string {
  let current = start;
  while (true) {
    if (fs.existsSync(path.join(current, "package.json")) && fs.existsSync(path.join(current, "src"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error("Unable to locate repository root from test helper.");
    }
    current = parent;
  }
}

const repoRoot = findRepoRoot(path.dirname(fileURLToPath(import.meta.url)));

export function repoPath(...parts: string[]): string {
  return path.join(repoRoot, ...parts);
}

export function makeTempEnv(): { root: string; pacHome: string; env: NodeJS.ProcessEnv } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pac-test-"));
  const pacHome = path.join(root, "pac-home");
  fs.mkdirSync(pacHome, { recursive: true });
  return {
    root,
    pacHome,
    env: {
      ...process.env,
      PAC_HOME: pacHome,
      PAC_AGENTS_HOME: path.join(root, ".agents"),
      HOME: root,
      USERPROFILE: root,
    },
  };
}

export function runCli(
  bin: "pac" | "pac-ro",
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): { status: number | null; stdout: string; stderr: string; json: any } {
  const script = repoPath("dist", "cli", `${bin}.js`);
  const result = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, ...args], {
    cwd: options.cwd ?? process.cwd(),
    env: options.env ?? process.env,
    encoding: "utf8",
  });
  let json: any = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  if (result.status !== 0 && !stderr && stdout) {
    return {
      status: result.status,
      stdout,
      stderr: stdout,
      json,
    };
  }
  return {
    status: result.status,
    stdout,
    stderr,
    json,
  };
}
