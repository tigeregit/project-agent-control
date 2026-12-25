import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile } from "./fs-atomic.js";
import { globalAgentsHome, isPathInside, realpathSafe } from "./paths.js";

const INJECTED_SKILL_NAME = "project-session-reader";

export const PROJECT_SKILL_TARGET = [".agents", "skills", INJECTED_SKILL_NAME] as const;

/** Older pac versions also copied the reader into these agent-specific trees. */
export const LEGACY_SKILL_TARGETS = [
  [".claude", "skills", INJECTED_SKILL_NAME],
  [".qwen", "skills", INJECTED_SKILL_NAME],
  [".codex", "skills", INJECTED_SKILL_NAME],
] as const;

export const SKILL_TARGETS = [PROJECT_SKILL_TARGET, ...LEGACY_SKILL_TARGETS] as const;

const GUIDANCE =
  "When a prompt references a prior session_id, use the project-session-reader skill and `pac-ro list|search|read`. Do not guess historical decisions.\n";

export function bundledSkillsRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "..", "..", "skills"),
    path.resolve(here, "..", "..", "..", "skills"),
    path.resolve(process.cwd(), "skills"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "project-session-reader", "SKILL.md"))) {
      return candidate;
    }
  }
  throw new Error("Bundled skills directory not found.");
}

function readBundledSkill(): string {
  return fs.readFileSync(
    path.join(bundledSkillsRoot(), "project-session-reader", "SKILL.md"),
    "utf8",
  );
}

function ensureGuidanceFile(filePath: string): void {
  let existing = "";
  if (fs.existsSync(filePath)) {
    existing = fs.readFileSync(filePath, "utf8");
    if (existing.includes("project-session-reader") || existing.includes("pac-ro")) {
      return;
    }
    const prefix = existing.endsWith("\n") ? existing : `${existing}\n`;
    atomicWriteFile(filePath, `${prefix}\n${GUIDANCE}`);
    return;
  }
  atomicWriteFile(filePath, GUIDANCE);
}

export function projectReaderSkillPath(projectRoot: string): string {
  return path.join(projectRoot, ...PROJECT_SKILL_TARGET, "SKILL.md");
}

export function globalReaderSkillDir(): string {
  return path.join(globalAgentsHome(), "skills", INJECTED_SKILL_NAME);
}

export function globalReaderSkillPath(): string {
  return path.join(globalReaderSkillDir(), "SKILL.md");
}

export function isGlobalReaderInstalled(): boolean {
  return fs.existsSync(globalReaderSkillPath());
}

export function ensureProjectGuidance(projectRoot: string): string[] {
  const agents = path.join(projectRoot, "AGENTS.md");
  const claude = path.join(projectRoot, "CLAUDE.md");
  ensureGuidanceFile(agents);
  ensureGuidanceFile(claude);
  return [agents, claude];
}

export function injectProjectSkills(projectRoot: string): string[] {
  const skill = readBundledSkill();
  const dir = path.join(projectRoot, ...PROJECT_SKILL_TARGET);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, "SKILL.md");
  atomicWriteFile(dest, skill);
  return [dest, ...ensureProjectGuidance(projectRoot)];
}

function isLexicallyInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function isBrokenSymlink(target: string): boolean {
  try {
    return fs.lstatSync(target).isSymbolicLink() && !fs.existsSync(target);
  } catch {
    return false;
  }
}

function assertRemovableSkillDir(root: string, skillDir: string, scope: string): void {
  if (!isLexicallyInside(root, skillDir)) {
    throw new Error(`Refusing to remove skill path that escapes the ${scope}: ${skillDir}`);
  }
  if (path.basename(skillDir) !== INJECTED_SKILL_NAME) {
    throw new Error(`Refusing to remove unexpected skill directory: ${skillDir}`);
  }

  const rootReal = realpathSafe(root);
  let current = path.resolve(root);
  const relative = path.relative(current, path.resolve(skillDir));
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const present = fs.existsSync(current) || isBrokenSymlink(current);
    if (!present) {
      return;
    }
    const stat = fs.lstatSync(current);
    if (!stat.isSymbolicLink()) {
      continue;
    }
    if (current === path.resolve(skillDir)) {
      // Unlink the injected skill symlink itself; never follow it.
      return;
    }
    if (isBrokenSymlink(current) || !isPathInside(rootReal, realpathSafe(current))) {
      throw new Error(`Refusing to remove skill path that escapes the ${scope}: ${skillDir}`);
    }
  }

  if (!fs.existsSync(skillDir) && !isBrokenSymlink(skillDir)) {
    return;
  }
  const real = realpathSafe(skillDir);
  if (!isPathInside(rootReal, real)) {
    throw new Error(`Refusing to remove skill path that escapes the ${scope}: ${skillDir}`);
  }
}

function removeSkillDir(root: string, skillDir: string, scope: string): boolean {
  const present = fs.existsSync(skillDir) || isBrokenSymlink(skillDir);
  if (!present) {
    return false;
  }
  assertRemovableSkillDir(root, skillDir, scope);
  const stat = fs.lstatSync(skillDir);
  if (stat.isSymbolicLink()) {
    fs.unlinkSync(skillDir);
  } else {
    fs.rmSync(skillDir, { recursive: true, force: true });
  }
  return true;
}

export function removeInjectedProjectSkills(projectRoot: string): {
  removed: string[];
  missing: string[];
} {
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    throw new Error(`Project directory is missing: ${projectRoot}`);
  }

  const removed: string[] = [];
  const missing: string[] = [];
  for (const parts of SKILL_TARGETS) {
    const skillDir = path.join(projectRoot, ...parts);
    if (removeSkillDir(projectRoot, skillDir, "project")) {
      removed.push(skillDir);
    } else {
      missing.push(skillDir);
    }
  }
  return { removed, missing };
}

export function installGlobalReaderSkill(): { path: string; installed: true } {
  const dest = globalReaderSkillPath();
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  atomicWriteFile(dest, readBundledSkill());
  return { path: dest, installed: true };
}

export function removeGlobalReaderSkill(): { path: string; removed: boolean } {
  const skillDir = globalReaderSkillDir();
  const agentsHome = globalAgentsHome();
  const removed = removeSkillDir(agentsHome, skillDir, "global agents directory");
  return { path: skillDir, removed };
}
