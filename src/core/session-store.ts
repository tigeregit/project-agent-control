import fs from "node:fs";
import { nowIso } from "./ids.js";
import { detectFts5Trigram, openSqlite, type SqliteDb } from "./sqlite.js";
import { sanitizeSecrets, snippetAround } from "./sanitizer.js";
import type {
  AdapterId,
  BlockReason,
  EventKind,
  EventRole,
  SessionEvent,
  SessionRecord,
  SessionStatus,
} from "./types.js";

const SESSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL,
  adapter TEXT NOT NULL,
  model TEXT,
  reasoning_level TEXT,
  permission_profile TEXT,
  native_session_id TEXT,
  acpx_scope_key TEXT,
  parent_session_id TEXT,
  referenced_sessions_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,
  block_reason_json TEXT,
  summary TEXT,
  touched_files_json TEXT NOT NULL DEFAULT '[]',
  artifacts_json TEXT NOT NULL DEFAULT '[]',
  last_action TEXT,
  pid INTEGER,
  run_id TEXT,
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  turn_index INTEGER NOT NULL,
  role TEXT NOT NULL,
  kind TEXT NOT NULL,
  content TEXT NOT NULL,
  payload_json TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_session_turn ON events(session_id, turn_index);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
`;

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToSession(row: Record<string, unknown>): SessionRecord {
  return {
    session_id: String(row.session_id),
    project_id: String(row.project_id),
    title: String(row.title ?? ""),
    agent: String(row.agent),
    adapter: String(row.adapter) as AdapterId,
    model: (row.model as string | null) ?? null,
    reasoning_level: (row.reasoning_level as string | null) ?? null,
    permission_profile: (row.permission_profile as string | null) ?? null,
    native_session_id: (row.native_session_id as string | null) ?? null,
    acpx_scope_key: (row.acpx_scope_key as string | null) ?? null,
    parent_session_id: (row.parent_session_id as string | null) ?? null,
    referenced_sessions: parseJson<string[]>(String(row.referenced_sessions_json ?? "[]"), []),
    status: String(row.status) as SessionStatus,
    block_reason: parseJson<BlockReason | null>(
      (row.block_reason_json as string | null) ?? null,
      null,
    ),
    summary: (row.summary as string | null) ?? null,
    touched_files: parseJson<string[]>(String(row.touched_files_json ?? "[]"), []),
    artifacts: parseJson<string[]>(String(row.artifacts_json ?? "[]"), []),
    last_action: (row.last_action as string | null) ?? null,
    pid: row.pid === null || row.pid === undefined ? null : Number(row.pid),
    run_id: (row.run_id as string | null) ?? null,
    created_at: String(row.created_at),
    last_active_at: String(row.last_active_at),
    deleted_at: (row.deleted_at as string | null) ?? null,
  };
}

export function initSessionsDb(dbPath: string): void {
  const db = openSqlite(dbPath);
  try {
    db.exec(SESSION_SCHEMA);
    const fts = detectFts5Trigram(db);
    if (fts.trigram) {
      db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
          session_id UNINDEXED,
          turn_index UNINDEXED,
          role UNINDEXED,
          event_id UNINDEXED,
          content,
          tokenize='trigram'
        );
      `);
    } else if (fts.fts5) {
      db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
          session_id UNINDEXED,
          turn_index UNINDEXED,
          role UNINDEXED,
          event_id UNINDEXED,
          content
        );
      `);
    }
    db.exec(
      "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    );
    db.prepare(
      "INSERT OR REPLACE INTO meta(key, value) VALUES ('fts_trigram', ?)",
    ).run(fts.trigram ? "1" : "0");
    db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('fts5', ?)").run(
      fts.fts5 ? "1" : "0",
    );
  } finally {
    db.close();
  }
}

export function openSessionsDb(dbPath: string, readOnly = false): SqliteDb {
  if (!readOnly && !fs.existsSync(dbPath)) {
    initSessionsDb(dbPath);
  }
  const db = openSqlite(dbPath, { readOnly });
  if (!readOnly) {
    db.exec(SESSION_SCHEMA);
  }
  return db;
}

export function insertSession(db: SqliteDb, session: SessionRecord): void {
  db.prepare(
    `INSERT INTO sessions (
      session_id, project_id, title, agent, adapter, model, reasoning_level, permission_profile,
      native_session_id, acpx_scope_key, parent_session_id, referenced_sessions_json, status,
      block_reason_json, summary, touched_files_json, artifacts_json, last_action, pid, run_id,
      created_at, last_active_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    session.session_id,
    session.project_id,
    session.title,
    session.agent,
    session.adapter,
    session.model,
    session.reasoning_level,
    session.permission_profile,
    session.native_session_id,
    session.acpx_scope_key,
    session.parent_session_id,
    JSON.stringify(session.referenced_sessions),
    session.status,
    session.block_reason ? JSON.stringify(session.block_reason) : null,
    session.summary,
    JSON.stringify(session.touched_files),
    JSON.stringify(session.artifacts),
    session.last_action,
    session.pid,
    session.run_id,
    session.created_at,
    session.last_active_at,
    session.deleted_at,
  );
}

export function updateSession(db: SqliteDb, session: SessionRecord): void {
  db.prepare(
    `UPDATE sessions SET
      title=?, agent=?, adapter=?, model=?, reasoning_level=?, permission_profile=?,
      native_session_id=?, acpx_scope_key=?, parent_session_id=?, referenced_sessions_json=?,
      status=?, block_reason_json=?, summary=?, touched_files_json=?, artifacts_json=?,
      last_action=?, pid=?, run_id=?, last_active_at=?, deleted_at=?
     WHERE session_id=?`,
  ).run(
    session.title,
    session.agent,
    session.adapter,
    session.model,
    session.reasoning_level,
    session.permission_profile,
    session.native_session_id,
    session.acpx_scope_key,
    session.parent_session_id,
    JSON.stringify(session.referenced_sessions),
    session.status,
    session.block_reason ? JSON.stringify(session.block_reason) : null,
    session.summary,
    JSON.stringify(session.touched_files),
    JSON.stringify(session.artifacts),
    session.last_action,
    session.pid,
    session.run_id,
    session.last_active_at,
    session.deleted_at,
    session.session_id,
  );
}

export function getSession(db: SqliteDb, sessionId: string): SessionRecord {
  const row = db
    .prepare("SELECT * FROM sessions WHERE session_id = ?")
    .get(sessionId) as Record<string, unknown> | undefined;
  if (!row || row.deleted_at) {
    throw new Error(`Session not found: ${sessionId}`);
  }
  return rowToSession(row);
}

export function listSessions(
  db: SqliteDb,
  filters: { agent?: string; status?: string; includeDeleted?: boolean } = {},
): SessionRecord[] {
  const clauses = [];
  const params: Array<string | number> = [];
  if (!filters.includeDeleted) {
    clauses.push("deleted_at IS NULL");
  }
  if (filters.agent) {
    clauses.push("agent = ?");
    params.push(filters.agent);
  }
  if (filters.status) {
    clauses.push("status = ?");
    params.push(filters.status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(`SELECT * FROM sessions ${where} ORDER BY last_active_at DESC`)
    .all(...params) as Record<string, unknown>[];
  return rows.map(rowToSession);
}

export function nextTurnIndex(db: SqliteDb, sessionId: string): number {
  const row = db
    .prepare("SELECT COALESCE(MAX(turn_index), 0) AS n FROM events WHERE session_id = ?")
    .get(sessionId) as { n: number };
  return Number(row.n) + 1;
}

export function appendEvent(
  db: SqliteDb,
  event: Omit<SessionEvent, "event_id" | "created_at"> & { created_at?: string },
): SessionEvent {
  const content = sanitizeSecrets(event.content);
  const created = event.created_at ?? nowIso();
  const result = db
    .prepare(
      `INSERT INTO events (session_id, turn_index, role, kind, content, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      event.session_id,
      event.turn_index,
      event.role,
      event.kind,
      content,
      event.payload_json,
      created,
    );
  const eventId = Number(result.lastInsertRowid);
  try {
    db.prepare(
      `INSERT INTO events_fts (session_id, turn_index, role, event_id, content)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(event.session_id, event.turn_index, event.role, eventId, content);
  } catch {
    // FTS table may be absent on exotic SQLite builds; LIKE fallback still works.
  }
  return {
    event_id: eventId,
    session_id: event.session_id,
    turn_index: event.turn_index,
    role: event.role,
    kind: event.kind,
    content,
    payload_json: event.payload_json,
    created_at: created,
  };
}

export function listEvents(
  db: SqliteDb,
  sessionId: string,
  options: { fromTurn?: number; toTurn?: number } = {},
): SessionEvent[] {
  const clauses = ["session_id = ?"];
  const params: Array<string | number> = [sessionId];
  if (options.fromTurn !== undefined) {
    clauses.push("turn_index >= ?");
    params.push(options.fromTurn);
  }
  if (options.toTurn !== undefined) {
    clauses.push("turn_index <= ?");
    params.push(options.toTurn);
  }
  return db
    .prepare(
      `SELECT * FROM events WHERE ${clauses.join(" AND ")} ORDER BY event_id ASC`,
    )
    .all(...params) as unknown as SessionEvent[];
}

export interface SearchHit {
  session_id: string;
  turn_index: number;
  role: string;
  event_id: number;
  snippet: string;
  rank: number;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function ftsPhrase(query: string): string {
  return `"${query.replace(/"/g, '""')}"`;
}

export function searchEvents(
  db: SqliteDb,
  query: string,
  options: { sessionId?: string; role?: string; limit?: number } = {},
): SearchHit[] {
  const limit = options.limit ?? 8;
  const needle = query.trim();
  if (!needle) return [];
  const hits: SearchHit[] = [];
  const useFts = needle.length >= 3;
  if (useFts) {
    try {
      const clauses = ["events_fts MATCH ?"];
      const params: Array<string | number> = [ftsPhrase(needle)];
      if (options.sessionId) {
        clauses.push("session_id = ?");
        params.push(options.sessionId);
      }
      if (options.role) {
        clauses.push("role = ?");
        params.push(options.role);
      }
      params.push(limit);
      const rows = db
        .prepare(
          `SELECT session_id, turn_index, role, event_id,
                  snippet(events_fts, 4, '[', ']', '...', 16) AS snippet,
                  bm25(events_fts) AS rank
           FROM events_fts
           WHERE ${clauses.join(" AND ")}
           ORDER BY rank
           LIMIT ?`,
        )
        .all(...params) as Array<Record<string, unknown>>;
      for (const row of rows) {
        hits.push({
          session_id: String(row.session_id),
          turn_index: Number(row.turn_index),
          role: String(row.role),
          event_id: Number(row.event_id),
          snippet: String(row.snippet ?? ""),
          rank: Number(row.rank ?? 0),
        });
      }
    } catch {
      // Fall through to LIKE.
    }
  }
  if (hits.length === 0) {
    const clauses = ["content LIKE ? ESCAPE '\\'"];
    const params: Array<string | number> = [`%${escapeLike(needle)}%`];
    if (options.sessionId) {
      clauses.push("session_id = ?");
      params.push(options.sessionId);
    }
    if (options.role) {
      clauses.push("role = ?");
      params.push(options.role);
    }
    params.push(limit);
    const rows = db
      .prepare(
        `SELECT event_id, session_id, turn_index, role, content
         FROM events
         WHERE ${clauses.join(" AND ")}
         ORDER BY event_id DESC
         LIMIT ?`,
      )
      .all(...params) as Array<Record<string, unknown>>;
    for (const row of rows) {
      hits.push({
        session_id: String(row.session_id),
        turn_index: Number(row.turn_index),
        role: String(row.role),
        event_id: Number(row.event_id),
        snippet: snippetAround(String(row.content ?? ""), needle),
        rank: 0,
      });
    }
  }
  return hits;
}

export function insertRun(
  db: SqliteDb,
  run: { run_id: string; session_id: string; status: string; started_at: string },
): void {
  db.prepare(
    "INSERT INTO runs (run_id, session_id, status, started_at) VALUES (?, ?, ?, ?)",
  ).run(run.run_id, run.session_id, run.status, run.started_at);
}

export function finishRun(
  db: SqliteDb,
  runId: string,
  status: string,
  error?: string | null,
): void {
  db.prepare(
    "UPDATE runs SET status = ?, finished_at = ?, error = ? WHERE run_id = ?",
  ).run(status, nowIso(), error ?? null, runId);
}

export type { EventKind, EventRole };
