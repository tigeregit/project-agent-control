import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeTempEnv, runCli } from "./helpers.js";

const PROJECT_SKILL_DIR = [".agents", "skills", "project-session-reader"];
const LEGACY_SKILL_DIRS = [
  [".claude", "skills", "project-session-reader"],
  [".qwen", "skills", "project-session-reader"],
  [".codex", "skills", "project-session-reader"],
];

test("project create injects project-session-reader only under .agents/skills", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "agents-only");
  const created = runCli(
    "pac",
    ["--json", "project", "create", "agents-only", "--path", projectPath],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(created.status, 0, created.stderr);
  assert.equal(
    fs.existsSync(path.join(projectPath, ".agents", "skills", "project-session-reader", "SKILL.md")),
    true,
  );
  assert.equal(fs.existsSync(path.join(projectPath, ".claude")), false);
  assert.equal(fs.existsSync(path.join(projectPath, ".codex")), false);
  assert.equal(fs.existsSync(path.join(projectPath, ".qwen")), false);
  assert.equal(fs.existsSync(path.join(ctx.root, ".agents")), false);
});

test("project remove-skills deletes injected skills and keeps unrelated skills", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "skill-cleanup");
  const created = runCli(
    "pac",
    ["--json", "project", "create", "skill-cleanup", "--path", projectPath],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(created.status, 0, created.stderr);

  const unrelated = path.join(projectPath, ".agents", "skills", "user-custom-skill");
  fs.mkdirSync(unrelated, { recursive: true });
  fs.writeFileSync(path.join(unrelated, "SKILL.md"), "---\nname: user-custom-skill\ndescription: Keep me.\n---\n");

  const removed = runCli("pac", ["--json", "project", "remove-skills", "skill-cleanup"], {
    env: ctx.env,
  });
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(removed.json.ok, true);
  assert.equal(removed.json.removed.length, 1);
  assert.equal(fs.existsSync(path.join(projectPath, ...PROJECT_SKILL_DIR)), false);
  assert.equal(fs.existsSync(path.join(unrelated, "SKILL.md")), true);
  assert.equal(fs.existsSync(path.join(projectPath, ".pac", "project.yaml")), true);

  const restored = runCli("pac", ["--json", "project", "init-skills", "skill-cleanup"], {
    env: ctx.env,
  });
  assert.equal(restored.status, 0, restored.stderr);
  assert.equal(
    fs.existsSync(path.join(projectPath, ".agents", "skills", "project-session-reader", "SKILL.md")),
    true,
  );
  assert.equal(fs.existsSync(path.join(projectPath, ".claude")), false);
});

test("project remove-skills also deletes legacy agent-specific reader copies", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "legacy-skills");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "legacy-skills", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );

  for (const parts of LEGACY_SKILL_DIRS) {
    const dir = path.join(projectPath, ...parts);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SKILL.md"), "legacy reader\n");
  }
  const unrelatedClaude = path.join(projectPath, ".claude", "skills", "keep-me");
  fs.mkdirSync(unrelatedClaude, { recursive: true });
  fs.writeFileSync(path.join(unrelatedClaude, "SKILL.md"), "keep\n");

  const removed = runCli("pac", ["--json", "project", "remove-skills", "legacy-skills"], {
    env: ctx.env,
  });
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(removed.json.removed.length, 1 + LEGACY_SKILL_DIRS.length);
  assert.equal(fs.existsSync(path.join(projectPath, ...PROJECT_SKILL_DIR)), false);
  for (const parts of LEGACY_SKILL_DIRS) {
    assert.equal(fs.existsSync(path.join(projectPath, ...parts)), false);
  }
  assert.equal(fs.existsSync(path.join(unrelatedClaude, "SKILL.md")), true);
});

test("project remove-skills is idempotent and supports --json", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "idempotent-skills");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "idempotent-skills", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );

  const first = runCli("pac", ["--json", "project", "remove-skills", "idempotent-skills"], {
    env: ctx.env,
  });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.json.removed.length, 1);

  const second = runCli("pac", ["--json", "project", "remove-skills", "idempotent-skills"], {
    env: ctx.env,
  });
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.json.ok, true);
  assert.equal(second.json.removed.length, 0);
  assert.equal(second.json.missing.length, 1 + LEGACY_SKILL_DIRS.length);
});

test("project remove-skills refuses a symlink that escapes the project", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "symlink-skills");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "symlink-skills", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );

  const outside = path.join(ctx.root, "outside-skill");
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, "SKILL.md"), "keep-outside\n");

  const injected = path.join(projectPath, ".agents", "skills", "project-session-reader");
  fs.rmSync(injected, { recursive: true, force: true });
  fs.symlinkSync(outside, injected);

  const removed = runCli("pac", ["--json", "project", "remove-skills", "symlink-skills"], {
    env: ctx.env,
  });
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(fs.existsSync(path.join(outside, "SKILL.md")), true);
  assert.equal(fs.existsSync(injected), false);
});
