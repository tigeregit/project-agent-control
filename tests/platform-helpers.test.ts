import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { atomicWriteFile } from "../src/core/fs-atomic.js";
import { isPathInside, pacHome, realpathSafe } from "../src/core/paths.js";
import { killProcessTree, resolveExecutable } from "../src/core/process.js";
import { nodeMeetsMinimum } from "../src/core/doctor.js";
import { makeTempEnv, runCli } from "./helpers.js";

test("path helpers use realpath and reject escapes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pac-path-"));
  const inside = path.join(root, "child");
  fs.mkdirSync(inside);
  assert.equal(isPathInside(root, inside), true);
  assert.equal(isPathInside(root, path.join(root, "..")), false);
  const expectedReal = fs.realpathSync.native
    ? fs.realpathSync.native(root)
    : fs.realpathSync(root);
  assert.equal(realpathSafe(root), expectedReal);
});

test("PAC_HOME override and atomic writes work", () => {
  const ctx = makeTempEnv();
  const previous = process.env.PAC_HOME;
  process.env.PAC_HOME = ctx.pacHome;
  try {
    assert.equal(pacHome(), path.resolve(ctx.pacHome));
    const file = path.join(ctx.root, "atomic.txt");
    atomicWriteFile(file, "one");
    atomicWriteFile(file, "two");
    assert.equal(fs.readFileSync(file, "utf8"), "two");
  } finally {
    if (previous === undefined) delete process.env.PAC_HOME;
    else process.env.PAC_HOME = previous;
  }
});

test("resolveExecutable finds node and killProcessTree stops a child", async () => {
  const resolved = resolveExecutable(process.platform === "win32" ? "node.exe" : "node")
    ?? resolveExecutable("node");
  assert.ok(resolved);

  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    detached: process.platform !== "win32",
    stdio: "ignore",
  });
  assert.ok(child.pid);
  await killProcessTree(child.pid!);
  await new Promise((resolve) => setTimeout(resolve, 300));
  let alive = true;
  try {
    process.kill(child.pid!, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false);
});

test("doctor reports Node >= 22.13.0 and CLI help works", () => {
  assert.equal(nodeMeetsMinimum(process.version), true);
  assert.equal(nodeMeetsMinimum("v22.12.0"), false);
  const ctx = makeTempEnv();
  const doctor = runCli("pac", ["--json", "doctor"], { env: ctx.env });
  assert.equal(doctor.status, 0, `${doctor.stderr}\n${doctor.stdout}`);
  assert.equal(doctor.json.ok, true, `${doctor.stderr}\n${doctor.stdout}`);
  const help = runCli("pac", ["--help"], { env: ctx.env });
  const roHelp = runCli("pac-ro", ["--help"], { env: ctx.env });
  assert.equal(help.status, 0);
  assert.equal(roHelp.status, 0);
  assert.match(help.stdout, /pac doctor/);
  assert.match(roHelp.stdout, /read-only/);
  assert.doesNotMatch(roHelp.stdout, /\[--cwd/);
  assert.match(roHelp.stdout, /process\.cwd\(\)/);
  assert.match(roHelp.stdout, /Rejects --cwd/);
});
