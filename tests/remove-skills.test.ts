import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeTempEnv, runCli } from "./helpers.js";

const INJECTED_SKILL_DIRS = [
  [".agents", "skills", "project-session-reader"],
  [".claude", "skills", "project-session-reader"],
  [".qwen", "skills", "project-session-reader"],
  [".codex", "skills", "project-session-reader"],
];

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
  assert.equal(removed.json.removed.length, INJECTED_SKILL_DIRS.length);

  for (const parts of INJECTED_SKILL_DIRS) {
    assert.equal(fs.existsSync(path.join(projectPath, ...parts)), false);
  }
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
  assert.equal(first.json.removed.length, INJECTED_SKILL_DIRS.length);

  const second = runCli("pac", ["--json", "project", "remove-skills", "idempotent-skills"], {
    env: ctx.env,
  });
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.json.ok, true);
  assert.equal(second.json.removed.length, 0);
  assert.equal(second.json.missing.length, INJECTED_SKILL_DIRS.length);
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
