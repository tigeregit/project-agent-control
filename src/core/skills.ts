import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile } from "./fs-atomic.js";
import { isPathInside, realpathSafe } from "./paths.js";

const INJECTED_SKILL_NAME = "project-session-reader";

export const SKILL_TARGETS = [
  [".agents", "skills", INJECTED_SKILL_NAME],
  [".claude", "skills", INJECTED_SKILL_NAME],
  [".qwen", "skills", INJECTED_SKILL_NAME],
  [".codex", "skills", INJECTED_SKILL_NAME],
] as const;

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

export function injectProjectSkills(projectRoot: string): string[] {
  const skill = readBundledSkill();
  const written: string[] = [];
  for (const parts of SKILL_TARGETS) {
    const dir = path.join(projectRoot, ...parts);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, "SKILL.md");
    atomicWriteFile(dest, skill);
    written.push(dest);
  }
  ensureGuidanceFile(path.join(projectRoot, "AGENTS.md"));
  ensureGuidanceFile(path.join(projectRoot, "CLAUDE.md"));
  written.push(path.join(projectRoot, "AGENTS.md"), path.join(projectRoot, "CLAUDE.md"));
  return written;
}

function isLexicallyInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function assertRemovableSkillDir(projectRoot: string, skillDir: string): void {
  if (!isLexicallyInside(projectRoot, skillDir)) {
    throw new Error(`Refusing to remove skill path that escapes the project: ${skillDir}`);
  }
  if (path.basename(skillDir) !== INJECTED_SKILL_NAME) {
    throw new Error(`Refusing to remove unexpected skill directory: ${skillDir}`);
  }

  const rootReal = realpathSafe(projectRoot);
  let current = path.resolve(projectRoot);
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
      throw new Error(`Refusing to remove skill path that escapes the project: ${skillDir}`);
    }
  }

  if (!fs.existsSync(skillDir) && !isBrokenSymlink(skillDir)) {
    return;
  }
  const real = realpathSafe(skillDir);
  if (!isPathInside(rootReal, real)) {
    throw new Error(`Refusing to remove skill path that escapes the project: ${skillDir}`);
  }
}

function isBrokenSymlink(target: string): boolean {
  try {
    return fs.lstatSync(target).isSymbolicLink() && !fs.existsSync(target);
  } catch {
    return false;
  }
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
    const present = fs.existsSync(skillDir) || isBrokenSymlink(skillDir);
    if (!present) {
      missing.push(skillDir);
      continue;
    }
    assertRemovableSkillDir(projectRoot, skillDir);
    const stat = fs.lstatSync(skillDir);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(skillDir);
    } else {
      fs.rmSync(skillDir, { recursive: true, force: true });
    }
    removed.push(skillDir);
  }
  return { removed, missing };
}
