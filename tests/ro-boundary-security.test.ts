import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { makeTempEnv, runCli } from "./helpers.js";

test("pac-ro is read-only and bound to the current project", () => {
  const ctx = makeTempEnv();
  const projectA = path.join(ctx.root, "proj-a");
  const projectB = path.join(ctx.root, "proj-b");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "proj-a", "--path", projectA], { env: ctx.env })
      .status,
    0,
  );
  assert.equal(
    runCli("pac", ["--json", "project", "create", "proj-b", "--path", projectB], { env: ctx.env })
      .status,
    0,
  );

  const outside = runCli("pac-ro", ["--json", "list"], { env: ctx.env, cwd: ctx.root });
  assert.notEqual(outside.status, 0);

  const listed = runCli("pac-ro", ["--json", "list"], { env: ctx.env, cwd: projectA });
  assert.equal(listed.status, 0, listed.stderr);

  const traversal = runCli("pac-ro", ["--json", "--project", projectB, "list"], {
    env: ctx.env,
    cwd: projectA,
  });
  assert.notEqual(traversal.status, 0);

  const cwdEscape = runCli("pac-ro", ["--json", "--cwd", projectB, "list"], {
    env: ctx.env,
    cwd: projectA,
  });
  assert.notEqual(cwdEscape.status, 0);
  assert.match(cwdEscape.stderr + cwdEscape.stdout, /--cwd|current working directory|process\.cwd/i);

  const db = new DatabaseSync(path.join(projectA, ".pac", "sessions.sqlite"), { readOnly: true });
  try {
    assert.throws(() => {
      db.exec("INSERT INTO sessions(session_id) VALUES ('x')");
    });
  } finally {
    db.close();
  }
});

test("pac-ro rejects sessions.sqlite symlink escapes", () => {
  const ctx = makeTempEnv();
  const projectA = path.join(ctx.root, "safe-a");
  const projectB = path.join(ctx.root, "safe-b");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "safe-a", "--path", projectA], { env: ctx.env })
      .status,
    0,
  );
  assert.equal(
    runCli("pac", ["--json", "project", "create", "safe-b", "--path", projectB], { env: ctx.env })
      .status,
    0,
  );

  const dbA = path.join(projectA, ".pac", "sessions.sqlite");
  const dbB = path.join(projectB, ".pac", "sessions.sqlite");
  fs.unlinkSync(dbA);
  fs.symlinkSync(dbB, dbA);

  const escaped = runCli("pac-ro", ["--json", "list"], { env: ctx.env, cwd: projectA });
  assert.notEqual(escaped.status, 0);
  assert.match(escaped.stderr + escaped.stdout, /outside|escape|project/i);
});
