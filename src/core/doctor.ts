import fs from "node:fs";
import os from "node:os";
import { commandExists, resolveExecutable, runCommand } from "./process.js";
import { pacHome } from "./paths.js";
import { detectFts5Trigram, openSqlite, sqliteVersion } from "./sqlite.js";

export interface CheckResult {
  name: string;
  ok: boolean;
  required: boolean;
  detail: string;
  hint?: string;
}

function parseNodeVersion(raw: string): { major: number; minor: number; patch: number } | null {
  const match = raw.trim().replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function nodeMeetsMinimum(version: string, minimum = "22.13.0"): boolean {
  const current = parseNodeVersion(version);
  const min = parseNodeVersion(minimum);
  if (!current || !min) return false;
  if (current.major !== min.major) return current.major > min.major;
  if (current.minor !== min.minor) return current.minor > min.minor;
  return current.patch >= min.patch;
}

async function versionOf(command: string, args: string[]): Promise<string | null> {
  const resolved = resolveExecutable(command);
  if (!resolved && !commandExists(command)) return null;
  try {
    const result = await runCommand(command, args, { timeoutMs: 15_000 });
    const text = `${result.stdout}\n${result.stderr}`.trim();
    if (result.exitCode !== 0) {
      return null;
    }
    return text.split(/\r?\n/).find((line) => line.trim()) ?? text;
  } catch {
    return null;
  }
}

export async function runDoctor(): Promise<{
  ok: boolean;
  platform: string;
  arch: string;
  checks: CheckResult[];
}> {
  const checks: CheckResult[] = [];
  const nodeVersion = process.version;
  const nodeOk = nodeMeetsMinimum(nodeVersion);
  checks.push({
    name: "node",
    ok: nodeOk,
    required: true,
    detail: `${nodeVersion} (${process.execPath})`,
    hint: nodeOk
      ? undefined
      : "Install Node.js 22 LTS (>=22.13.0) so built-in node:sqlite works without C++ build tools.",
  });

  const npmResolved = resolveExecutable("npm");
  const npmVersion = await versionOf("npm", ["-v"]);
  checks.push({
    name: "npm",
    ok: Boolean(npmVersion),
    required: true,
    detail: npmVersion
      ? `${npmVersion}${npmResolved ? ` (${npmResolved})` : ""}`
      : npmResolved
        ? `npm found at ${npmResolved} but failed to run`
        : "npm not found on PATH",
    hint: npmVersion ? undefined : "npm ships with the official Node.js installer.",
  });

  const gitVersion = await versionOf("git", ["--version"]);
  checks.push({
    name: "git",
    ok: Boolean(gitVersion),
    required: false,
    detail: gitVersion ?? "git not found on PATH",
    hint: gitVersion ? undefined : "Git is optional for pac itself, but required for --git-init and most coding projects.",
  });

  const acpxVersion = await versionOf("acpx", ["--version"]);
  checks.push({
    name: "acpx",
    ok: Boolean(acpxVersion),
    required: false,
    detail: acpxVersion ?? "acpx not found on PATH",
    hint: acpxVersion
      ? undefined
      : "Install acpx to drive Codex, Claude, Qwen, Antigravity, Grok Build, and DSH. The mock adapter works without it.",
  });

  const pacVersion = await versionOf("pac", ["--version"]);
  checks.push({
    name: "pac",
    ok: true,
    required: true,
    detail: pacVersion ?? `running from ${process.argv[1] ?? "pac"} (global pac not required for this process)`,
  });

  const pacRoVersion = await versionOf("pac-ro", ["--version"]);
  checks.push({
    name: "pac-ro",
    ok: Boolean(pacRoVersion) || true,
    required: false,
    detail: pacRoVersion ?? "pac-ro not found on PATH (install the same package globally)",
  });

  let sqliteDetail = "unavailable";
  let sqliteOk = false;
  try {
    const db = openSqlite(":memory:");
    try {
      const version = sqliteVersion(db);
      const fts = detectFts5Trigram(db);
      sqliteOk = fts.fts5;
      sqliteDetail = `sqlite ${version}; fts5=${fts.fts5}; trigram=${fts.trigram}`;
      if (!fts.trigram) {
        sqliteDetail += "; short/CJK queries will use LIKE fallback";
      }
    } finally {
      db.close();
    }
  } catch (error) {
    sqliteDetail = error instanceof Error ? error.message : String(error);
  }
  checks.push({
    name: "node:sqlite",
    ok: sqliteOk,
    required: true,
    detail: sqliteDetail,
    hint: sqliteOk ? undefined : "Upgrade to Node.js >=22.13.0 with built-in node:sqlite.",
  });

  try {
    fs.mkdirSync(pacHome(), { recursive: true });
    fs.accessSync(pacHome(), fs.constants.W_OK);
    checks.push({
      name: "pac_home",
      ok: true,
      required: true,
      detail: pacHome(),
    });
  } catch (error) {
    checks.push({
      name: "pac_home",
      ok: false,
      required: true,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  const zcode = commandExists("zcode");
  checks.push({
    name: "zcode",
    ok: true,
    required: false,
    detail: zcode ? `found at ${resolveExecutable("zcode")}` : "zcode not installed (optional)",
  });

  const ok = checks.filter((check) => check.required).every((check) => check.ok);
  return {
    ok,
    platform: `${process.platform} ${os.release()}`,
    arch: process.arch,
    checks,
  };
}
