import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeTempEnv, runCli } from "./helpers.js";

function globalReaderFile(ctx: ReturnType<typeof makeTempEnv>): string {
  return path.join(ctx.root, ".agents", "skills", "project-session-reader", "SKILL.md");
}

test("pac skills install-reader --global and remove-reader --global use an isolated home", () => {
  const ctx = makeTempEnv();
  const dest = globalReaderFile(ctx);

  const missingFlag = runCli("pac", ["--json", "skills", "install-reader"], { env: ctx.env });
  assert.notEqual(missingFlag.status, 0);

  const installed = runCli("pac", ["--json", "skills", "install-reader", "--global"], {
    env: ctx.env,
  });
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(installed.json.ok, true);
  assert.equal(installed.json.installed, true);
  assert.equal(fs.existsSync(dest), true);
  assert.match(fs.readFileSync(dest, "utf8"), /name: project-session-reader/);

  const unrelated = path.join(ctx.root, ".agents", "skills", "keep-me");
  fs.mkdirSync(unrelated, { recursive: true });
  fs.writeFileSync(path.join(unrelated, "SKILL.md"), "keep\n");

  const removed = runCli("pac", ["--json", "skills", "remove-reader", "--global"], {
    env: ctx.env,
  });
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(removed.json.ok, true);
  assert.equal(removed.json.removed, true);
  assert.equal(fs.existsSync(dest), false);
  assert.equal(fs.existsSync(path.join(unrelated, "SKILL.md")), true);

  const again = runCli("pac", ["--json", "skills", "remove-reader", "--global"], { env: ctx.env });
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.json.removed, false);
});

test("pac project create skips .agents injection when the global reader is installed", () => {
  const ctx = makeTempEnv();
  assert.equal(
    runCli("pac", ["--json", "skills", "install-reader", "--global"], { env: ctx.env }).status,
    0,
  );

  const projectPath = path.join(ctx.root, "global-skip");
  const created = runCli(
    "pac",
    ["--json", "project", "create", "global-skip", "--path", projectPath],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(created.status, 0, created.stderr);
  assert.equal(fs.existsSync(path.join(projectPath, ".agents")), false);
  assert.equal(fs.existsSync(path.join(projectPath, ".claude")), false);
  assert.equal(fs.existsSync(globalReaderFile(ctx)), true);

  const forced = runCli(
    "pac",
    [
      "--json",
      "project",
      "create",
      "global-force",
      "--path",
      path.join(ctx.root, "global-force"),
      "--project-skills",
    ],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(
    fs.existsSync(
      path.join(ctx.root, "global-force", ".agents", "skills", "project-session-reader", "SKILL.md"),
    ),
    true,
  );
});

test("pac project create --no-skills skips project injection and never writes ~/.agents", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "no-skills");
  const created = runCli(
    "pac",
    ["--json", "project", "create", "no-skills", "--path", projectPath, "--no-skills"],
    { env: ctx.env, cwd: ctx.root },
  );
  assert.equal(created.status, 0, created.stderr);
  assert.equal(fs.existsSync(path.join(projectPath, ".agents")), false);
  assert.equal(fs.existsSync(path.join(ctx.root, ".agents")), false);

  const doctor = runCli("pac", ["--json", "doctor"], { env: ctx.env });
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.equal(fs.existsSync(path.join(ctx.root, ".agents")), false);
});
