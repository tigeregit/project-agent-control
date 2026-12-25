import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { detectFts5Trigram, openSqlite } from "../src/core/sqlite.js";
import { makeTempEnv, runCli } from "./helpers.js";

test("node:sqlite supports FTS5 trigram in this environment", () => {
  const db = openSqlite(":memory:");
  try {
    const caps = detectFts5Trigram(db);
    assert.equal(caps.fts5, true);
    assert.equal(caps.trigram, true);
    db.exec("CREATE VIRTUAL TABLE docs USING fts5(body, tokenize='trigram')");
    db.prepare("INSERT INTO docs(body) VALUES (?)").run("护肤精华海报 dark gold");
    const zh = db.prepare("SELECT body FROM docs WHERE docs MATCH ?").all("护肤精");
    const en = db.prepare("SELECT body FROM docs WHERE docs MATCH ?").all("gold");
    assert.equal(zh.length, 1);
    assert.equal(en.length, 1);
  } finally {
    db.close();
  }
});

test("pac-ro search finds Chinese and English substrings, including short LIKE fallback", () => {
  const ctx = makeTempEnv();
  const projectPath = path.join(ctx.root, "search-lab");
  assert.equal(
    runCli("pac", ["--json", "project", "create", "search-lab", "--path", projectPath], {
      env: ctx.env,
    }).status,
    0,
  );
  const session = runCli(
    "pac",
    ["--json", "session", "create", "search-lab", "--agent", "mock"],
    { env: ctx.env },
  );
  const sessionId = session.json.session.session_id as string;
  const sent = runCli(
    "pac",
    [
      "--json",
      "session",
      "send",
      sessionId,
      "--prompt",
      "Use palette 暗金配色 and English token marigold-preview",
    ],
    { env: ctx.env },
  );
  assert.equal(sent.status, 0, sent.stderr);

  const chinese = runCli("pac-ro", ["--json", "search", "暗金配色"], {
    env: ctx.env,
    cwd: projectPath,
  });
  assert.equal(chinese.status, 0, chinese.stderr);
  assert.equal(chinese.json.hits.length > 0, true);

  const english = runCli("pac-ro", ["--json", "search", "marigold"], {
    env: ctx.env,
    cwd: projectPath,
  });
  assert.equal(english.status, 0, english.stderr);
  assert.equal(english.json.hits.length > 0, true);

  const shortZh = runCli("pac-ro", ["--json", "search", "配色"], {
    env: ctx.env,
    cwd: projectPath,
  });
  assert.equal(shortZh.status, 0, shortZh.stderr);
  assert.equal(shortZh.json.hits.length > 0, true);
});
