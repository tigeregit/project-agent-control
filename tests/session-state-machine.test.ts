import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { canSend, canTransition, classifyTurnOutcome } from "../src/core/state-machine.js";
import { makeTempEnv, runCli } from "./helpers.js";

test("state machine allows the documented transitions", () => {
  assert.equal(canTransition("created", "running"), true);
  assert.equal(canTransition("running", "idle"), true);
  assert.equal(canTransition("running", "blocked_needs_input"), true);
  assert.equal(canTransition("idle", "running"), true);
  assert.equal(canTransition("failed", "running"), true);
  assert.equal(canTransition("completed", "running"), false);
  assert.equal(canSend("blocked_needs_input"), true);
  assert.equal(canSend("canceled"), false);
});

test("detects [NEEDS_DECISION] and permission blocks", () => {
  const decision = classifyTurnOutcome({
    assistantText: "[NEEDS_DECISION]\nPick A or B",
    exitCode: 0,
  });
  assert.equal(decision.status, "blocked_needs_input");
  assert.equal(decision.block?.kind, "clarifying_question");

  const permission = classifyTurnOutcome({
    assistantText: "",
    stderrText: "PERMISSION_PROMPT_UNAVAILABLE",
    exitCode: 5,
  });
  assert.equal(permission.status, "blocked_needs_input");
  assert.equal(permission.block?.kind, "permission_request");
});

test("mock adapter idle, blocked, resume, async, and cross-agent history", async () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "history-lab");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "history-lab", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );

  const first = runCli(
    "pac",
    [
      "--json",
      "session",
      "create",
      "history-lab",
      "--agent",
      "mock",
      "--model",
      "mock-1",
      "--level",
      "high",
      "--perm",
      "workspace-write",
      "--title",
      "codex-like pass",
    ],
    { env: ctx.env },
  );
  assert.equal(first.status, 0, first.stderr);
  const firstId = first.json.session.session_id as string;

  const sent = runCli(
    "pac",
    [
      "--json",
      "session",
      "send",
      firstId,
      "--prompt",
      "Remember token 暗金配色 and write [MOCK:WRITE:deliverables/note.txt]",
    ],
    { env: ctx.env },
  );
  assert.equal(sent.status, 0, sent.stderr);
  assert.equal(sent.json.session.status, "idle");

  const blocked = runCli(
    "pac",
    ["--json", "session", "send", firstId, "--prompt", "[MOCK:ASK] choose palette"],
    { env: ctx.env },
  );
  assert.equal(blocked.status, 0, blocked.stderr);
  assert.equal(blocked.json.session.status, "blocked_needs_input");

  const approved = runCli(
    "pac",
    ["--json", "session", "approve", firstId, "--allow", "--note", "use dark gold"],
    { env: ctx.env },
  );
  assert.equal(approved.status, 0, approved.stderr);
  assert.equal(approved.json.session.status, "idle");

  const asyncSend = runCli(
    "pac",
    ["--json", "session", "send", firstId, "--prompt", "[MOCK:SLEEP:200] async ping", "--async"],
    { env: ctx.env },
  );
  assert.equal(asyncSend.status, 0, asyncSend.stderr);
  assert.equal(asyncSend.json.async, true);
  const waited = runCli("pac", ["--json", "session", "wait", firstId, "--timeout", "10"], {
    env: ctx.env,
  });
  assert.equal(waited.status, 0, waited.stderr);
  assert.equal(waited.json.session.status, "idle");

  const second = runCli(
    "pac",
    [
      "--json",
      "session",
      "create",
      "history-lab",
      "--agent",
      "mock",
      "--title",
      "claude-like follow-up",
      "--ref",
      firstId,
    ],
    { env: ctx.env },
  );
  assert.equal(second.status, 0, `${second.stderr}\n${second.stdout}`);
  assert.deepEqual(second.json.session.referenced_sessions, [firstId]);

  const listed = runCli("pac-ro", ["--json", "list"], { env: ctx.env, cwd: projectPath });
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(listed.json.sessions.length >= 2, true);

  const searched = runCli("pac-ro", ["--json", "search", "暗金配色"], {
    env: ctx.env,
    cwd: projectPath,
  });
  assert.equal(searched.status, 0, searched.stderr);
  assert.equal(searched.json.hits.length > 0, true);

  const closed = runCli("pac", ["--json", "session", "close", firstId, "--complete"], {
    env: ctx.env,
  });
  assert.equal(closed.status, 0, closed.stderr);
  assert.equal(closed.json.session.status, "completed");
});
