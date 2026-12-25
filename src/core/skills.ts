import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile } from "./fs-atomic.js";

const SKILL_TARGETS = [
  [".agents", "skills", "project-session-reader"],
  [".claude", "skills", "project-session-reader"],
  [".qwen", "skills", "project-session-reader"],
  [".codex", "skills", "project-session-reader"],
];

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
