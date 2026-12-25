import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeTempEnv, runCli } from "./helpers.js";

test("sync-native imports cwd-matching Codex JSONL and ignores other workspaces", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "native-lab");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "native-lab", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );

  const nativeDir = path.join(ctx.root, "native-codex");
  fs.mkdirSync(nativeDir, { recursive: true });
  fs.writeFileSync(
    path.join(nativeDir, "match.jsonl"),
    [
      JSON.stringify({ type: "session_meta", payload: { id: "native-1", cwd: projectPath } }),
      JSON.stringify({ type: "user", role: "user", cwd: projectPath, content: "native 手工会话 token-xyz" }),
      JSON.stringify({ type: "assistant", role: "assistant", content: "stored native reply" }),
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(nativeDir, "other.jsonl"),
    [
      JSON.stringify({ type: "session_meta", payload: { id: "native-2", cwd: path.join(ctx.root, "elsewhere") } }),
      JSON.stringify({ type: "user", role: "user", content: "should not import" }),
    ].join("\n"),
    "utf8",
  );

  const env = { ...ctx.env, PAC_NATIVE_CODEX_DIR: nativeDir };
  const synced = runCli("pac", ["--json", "session", "sync-native", "native-lab"], { env });
  assert.equal(synced.status, 0, synced.stderr);
  assert.equal(synced.json.imported, 1);

  const searched = runCli("pac-ro", ["--json", "search", "token-xyz"], {
    env,
    cwd: projectPath,
  });
  assert.equal(searched.status, 0, searched.stderr);
  assert.equal(searched.json.hits.length > 0, true);
});
