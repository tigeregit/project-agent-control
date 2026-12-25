import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeTempEnv, runCli } from "./helpers.js";

test("project create/list/search/inspect/rename/move/archive/soft-delete", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "serum-poster");

  const created = runCli(
    "pac",
    [
      "--json",
      "project",
      "create",
      "serum-poster",
      "--path",
      projectPath,
      "--title",
      "Serum Poster",
      "--domain",
      "design",
      "--tags",
      "poster,psd",
    ],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.json.project.slug, "serum-poster");
  assert.equal(fs.existsSync(path.join(projectPath, ".pac", "project.yaml")), true);
  assert.equal(fs.existsSync(path.join(projectPath, ".pac", "sessions.sqlite")), true);
  assert.equal(
    fs.existsSync(path.join(projectPath, ".agents", "skills", "project-session-reader", "SKILL.md")),
    true,
  );
  assert.equal(fs.existsSync(path.join(projectPath, ".claude")), false);
  assert.equal(fs.existsSync(path.join(projectPath, ".codex")), false);
  assert.equal(fs.existsSync(path.join(projectPath, ".qwen")), false);

  const listed = runCli("pac", ["--json", "project", "list"], { env: ctx.env });
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(listed.json.projects.length, 1);

  const searched = runCli("pac", ["--json", "project", "search", "Serum"], { env: ctx.env });
  assert.equal(searched.status, 0, searched.stderr);
  assert.equal(searched.json.projects[0].slug, "serum-poster");

  const inspected = runCli("pac", ["--json", "project", "inspect", "serum-poster"], { env: ctx.env });
  assert.equal(inspected.status, 0, inspected.stderr);
  assert.equal(inspected.json.project.title, "Serum Poster");

  const renamed = runCli(
    "pac",
    ["--json", "project", "rename", "serum-poster", "--title", "Serum Poster v2"],
    { env: ctx.env },
  );
  assert.equal(renamed.status, 0, renamed.stderr);
  assert.equal(renamed.json.project.title, "Serum Poster v2");

  const movedPath = path.join(ctx.root, "moved-poster");
  const moved = runCli("pac", ["--json", "project", "move", "serum-poster", movedPath], {
    env: ctx.env,
  });
  assert.equal(moved.status, 0, moved.stderr);
  assert.equal(fs.existsSync(movedPath), true);
  assert.equal(fs.existsSync(projectPath), false);
  const yaml = fs.readFileSync(path.join(movedPath, ".pac", "project.yaml"), "utf8");
  assert.match(yaml, /serum-poster/);

  const archived = runCli("pac", ["--json", "project", "archive", "serum-poster"], { env: ctx.env });
  assert.equal(archived.status, 0, archived.stderr);
  assert.equal(archived.json.project.status, "archived");

  const deleted = runCli("pac", ["--json", "project", "delete", "serum-poster"], { env: ctx.env });
  assert.equal(deleted.status, 0, deleted.stderr);
  assert.equal(deleted.json.soft_deleted, true);
  assert.equal(fs.existsSync(movedPath), false);
  assert.equal(fs.existsSync(deleted.json.trash_path), true);
});

test("project delete --purge requires matching --confirm", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "purge-me");
  const created = runCli(
    "pac",
    ["--json", "project", "create", "purge-me", "--path", projectPath],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(created.status, 0, created.stderr);
  const refused = runCli("pac", ["--json", "project", "delete", "purge-me", "--purge"], {
    env: ctx.env,
  });
  assert.notEqual(refused.status, 0);
  const purged = runCli(
    "pac",
    ["--json", "project", "delete", "purge-me", "--purge", "--confirm", "purge-me"],
    { env: ctx.env },
  );
  assert.equal(purged.status, 0, purged.stderr);
  assert.equal(purged.json.purged, true);
  assert.equal(fs.existsSync(projectPath), false);
});

test("project move refuses a running session", async () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "busy-project");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "busy-project", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );
  const session = runCli(
    "pac",
    ["--json", "session", "create", "busy-project", "--agent", "mock", "--title", "busy"],
    { env: ctx.env },
  );
  assert.equal(session.status, 0, session.stderr);
  const sent = runCli(
    "pac",
    [
      "--json",
      "session",
      "send",
      session.json.session.session_id,
      "--prompt",
      "[MOCK:SLEEP:1500] hold",
      "--async",
    ],
    { env: ctx.env },
  );
  assert.equal(sent.status, 0, sent.stderr);
  const moved = runCli(
    "pac",
    ["--json", "project", "move", "busy-project", path.join(ctx.root, "busy-moved")],
    { env: ctx.env },
  );
  assert.notEqual(moved.status, 0);
  assert.match(moved.stderr + moved.stdout, /running/i);
});
