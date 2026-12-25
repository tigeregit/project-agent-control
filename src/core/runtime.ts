import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { adapterIdForAgent, resolveAdapter } from "../adapters/registry.js";
import { atomicWriteJson, readJsonFile } from "./fs-atomic.js";
import { newRunId, newSessionId, nowIso } from "./ids.js";
import { locateSession } from "./lookup.js";
import { jobsDir, projectSessionsDbPath } from "./paths.js";
import { killProcessTree } from "./process.js";
import { getProject, listAllProjects, touchProject } from "./project-store.js";
import {
  appendEvent,
  finishRun,
  getSession,
  insertRun,
  insertSession,
  listSessions,
  nextTurnIndex,
  openSessionsDb,
  updateSession,
} from "./session-store.js";
import { assertTransition, canSend, classifyTurnOutcome } from "./state-machine.js";
import type { ProjectRecord, SessionRecord } from "./types.js";

export interface CreateSessionInput {
  project: string;
  agent: string;
  model?: string;
  level?: string;
  perm?: string;
  title?: string;
  refs?: string[];
  parent?: string;
}

interface JobFile {
  run_id: string;
  session_id: string;
  prompt: string;
  timeout_ms?: number;
}

function withDb<T>(project: ProjectRecord, fn: (db: ReturnType<typeof openSessionsDb>) => T): T {
  const db = openSessionsDb(projectSessionsDbPath(project.path));
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function pacCliPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "..", "cli", "pac.js");
}

export function createSession(input: CreateSessionInput): SessionRecord {
  const project = getProject(input.project);
  if (project.status === "archived" || project.status === "deleted") {
    throw new Error(`Cannot create a session on a ${project.status} project.`);
  }
  resolveAdapter(input.agent);
  const adapter = adapterIdForAgent(input.agent);
  const now = nowIso();
  const sessionId = newSessionId();
  const session: SessionRecord = {
    session_id: sessionId,
    project_id: project.project_id,
    title: input.title ?? `${input.agent} session`,
    agent: input.agent,
    adapter,
    model: input.model ?? project.defaults.model ?? null,
    reasoning_level: input.level ?? project.defaults.reasoning_level ?? null,
    permission_profile: input.perm ?? project.defaults.permission_profile ?? "workspace-write",
    native_session_id: null,
    acpx_scope_key: adapter === "acpx" ? `${input.agent}|${project.real_path}|${sessionId}` : null,
    parent_session_id: input.parent ?? input.refs?.[0] ?? null,
    referenced_sessions: input.refs ?? [],
    status: "created",
    block_reason: null,
    summary: null,
    touched_files: [],
    artifacts: [],
    last_action: "created",
    pid: null,
    run_id: null,
    created_at: now,
    last_active_at: now,
    deleted_at: null,
  };
  withDb(project, (db) => insertSession(db, session));
  touchProject(project.project_id);
  return session;
}

export function listProjectSessions(
  projectIdOrSlug: string | undefined,
  filters: { agent?: string; status?: string } = {},
): Array<SessionRecord & { project_slug: string; project_path: string }> {
  const projects = projectIdOrSlug
    ? [getProject(projectIdOrSlug)]
    : listAllProjects().filter((project) => project.status !== "deleted");
  const out: Array<SessionRecord & { project_slug: string; project_path: string }> = [];
  for (const project of projects) {
    const dbPath = projectSessionsDbPath(project.path);
    if (!fs.existsSync(dbPath)) continue;
    const db = openSessionsDb(dbPath, true);
    try {
      for (const session of listSessions(db, filters)) {
        out.push({ ...session, project_slug: project.slug, project_path: project.path });
      }
    } finally {
      db.close();
    }
  }
  return out.sort((a, b) => b.last_active_at.localeCompare(a.last_active_at));
}

export function getSessionStatus(sessionId: string): SessionRecord & { project_slug: string } {
  const located = locateSession(sessionId);
  return { ...located.session, project_slug: located.project.slug };
}

export function renameSession(sessionId: string, title: string): SessionRecord {
  const located = locateSession(sessionId);
  return withDb(located.project, (db) => {
    const session = getSession(db, sessionId);
    session.title = title;
    session.last_active_at = nowIso();
    updateSession(db, session);
    return session;
  });
}

export function deleteSession(sessionId: string): SessionRecord {
  const located = locateSession(sessionId);
  return withDb(located.project, (db) => {
    const session = getSession(db, sessionId);
    session.deleted_at = nowIso();
    session.last_active_at = session.deleted_at;
    if (session.status === "running") {
      session.status = "canceled";
    }
    updateSession(db, session);
    return session;
  });
}

export async function sendSession(options: {
  sessionId: string;
  prompt: string;
  async?: boolean;
  timeoutMs?: number;
}): Promise<Record<string, unknown>> {
  const located = locateSession(options.sessionId);
  const runId = newRunId();
  const db = openSessionsDb(located.dbPath);
  try {
    const session = getSession(db, options.sessionId);
    if (!canSend(session.status)) {
      throw new Error(`Cannot send to session in status ${session.status}`);
    }
    assertTransition(session.status, "running");
    session.status = "running";
    session.block_reason = null;
    session.run_id = runId;
    session.last_action = "send";
    session.last_active_at = nowIso();
    updateSession(db, session);
    insertRun(db, {
      run_id: runId,
      session_id: session.session_id,
      status: "running",
      started_at: nowIso(),
    });
    const turn = nextTurnIndex(db, session.session_id);
    appendEvent(db, {
      session_id: session.session_id,
      turn_index: turn,
      role: "user",
      kind: "user_prompt",
      content: options.prompt,
      payload_json: JSON.stringify({ refs: session.referenced_sessions }),
    });
  } finally {
    db.close();
  }

  if (options.async) {
    fs.mkdirSync(jobsDir(), { recursive: true });
    const jobPath = path.join(jobsDir(), `${runId}.json`);
    atomicWriteJson(jobPath, {
      run_id: runId,
      session_id: options.sessionId,
      prompt: options.prompt,
      timeout_ms: options.timeoutMs,
    } satisfies JobFile);
    if (process.env.PAC_INLINE_WORKER === "1") {
      void executeTurn(options.sessionId, options.prompt, options.timeoutMs).catch(() => {
        // Failures are persisted on the session record by executeTurn.
      });
    } else {
      const child = spawn(process.execPath, [pacCliPath(), "session", "_worker", "--job", jobPath], {
        detached: true,
        stdio: "ignore",
        cwd: located.project.path,
        env: process.env,
        windowsHide: true,
      });
      child.unref();
    }
    return {
      async: true,
      run_id: runId,
      session_id: options.sessionId,
      status: "running",
    };
  }

  const finished = await executeTurn(options.sessionId, options.prompt, options.timeoutMs);
  return { async: false, session: finished };
}

export async function executeTurn(
  sessionId: string,
  prompt: string,
  timeoutMs?: number,
): Promise<SessionRecord> {
  const located = locateSession(sessionId);
  const adapter = resolveAdapter(located.session.agent);
  try {
    const result = await adapter.runTurn({
      sessionId,
      nativeSessionId: located.session.native_session_id,
      cwd: located.project.path,
      prompt,
      agent: located.session.agent,
      model: located.session.model,
      reasoningLevel: located.session.reasoning_level,
      permissionProfile: located.session.permission_profile,
      timeoutMs,
    });
    const db = openSessionsDb(located.dbPath);
    try {
      const session = getSession(db, sessionId);
      const turnRow = db
        .prepare("SELECT COALESCE(MAX(turn_index), 1) AS n FROM events WHERE session_id = ?")
        .get(sessionId) as { n: number };
      const turn = Number(turnRow.n);
      for (const event of result.events) {
        appendEvent(db, {
          session_id: sessionId,
          turn_index: turn,
          role: event.role,
          kind: event.kind,
          content: event.content,
          payload_json: event.payload ? JSON.stringify(event.payload) : null,
        });
      }
      const outcome = result.block
        ? {
            status: "blocked_needs_input" as const,
            block: result.block,
            summary: result.block.detail,
          }
        : classifyTurnOutcome({
            assistantText: result.assistantText,
            stderrText: result.stderrText,
            exitCode: result.exitCode,
            canceled: result.canceled,
            timedOut: result.timedOut,
          });
      session.status = outcome.status;
      session.block_reason = outcome.block;
      session.summary = outcome.summary;
      session.native_session_id = result.nativeSessionId ?? session.native_session_id;
      session.touched_files = Array.from(new Set([...session.touched_files, ...result.touchedFiles]));
      session.artifacts = Array.from(new Set([...session.artifacts, ...result.artifacts]));
      session.last_action = outcome.status;
      session.last_active_at = nowIso();
      session.pid = null;
      updateSession(db, session);
      if (session.run_id) {
        finishRun(
          db,
          session.run_id,
          outcome.status,
          outcome.status === "failed" ? outcome.summary : null,
        );
      }
      if (result.assistantText) {
        appendEvent(db, {
          session_id: sessionId,
          turn_index: turn,
          role: "assistant",
          kind: "final_summary",
          content: outcome.summary,
          payload_json: null,
        });
      }
      touchProject(located.project.project_id);
      return session;
    } finally {
      db.close();
    }
  } catch (error) {
    const db = openSessionsDb(located.dbPath);
    try {
      const session = getSession(db, sessionId);
      session.status = "failed";
      session.summary = error instanceof Error ? error.message : String(error);
      session.last_action = "failed";
      session.last_active_at = nowIso();
      session.pid = null;
      updateSession(db, session);
      if (session.run_id) finishRun(db, session.run_id, "failed", session.summary);
      appendEvent(db, {
        session_id: sessionId,
        turn_index: Math.max(1, nextTurnIndex(db, sessionId) - 1),
        role: "system",
        kind: "status",
        content: session.summary ?? "Turn failed.",
        payload_json: null,
      });
      return session;
    } finally {
      db.close();
    }
  }
}

export async function runWorker(jobPath: string): Promise<void> {
  const job = readJsonFile<JobFile | null>(jobPath, null);
  if (!job) throw new Error(`Invalid job file: ${jobPath}`);
  await executeTurn(job.session_id, job.prompt, job.timeout_ms);
  try {
    fs.unlinkSync(jobPath);
  } catch {
    // Job file cleanup is best-effort.
  }
}

export async function waitForSession(sessionId: string, timeoutMs = 120_000): Promise<SessionRecord> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const session = locateSession(sessionId).session;
    if (session.status !== "running") {
      // Give a just-finished worker a brief window to close SQLite handles,
      // which matters on Windows where file locks can linger for a tick.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return locateSession(sessionId).session;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for session ${sessionId}`);
}

export async function approveSession(
  sessionId: string,
  allow: boolean,
  note?: string,
): Promise<SessionRecord> {
  const located = locateSession(sessionId);
  if (located.session.status !== "blocked_needs_input") {
    throw new Error(`Session is not blocked: ${located.session.status}`);
  }
  const decision = allow ? "ALLOW" : "DENY";
  const prompt = `[PAC_DECISION] ${decision}${note ? `: ${note}` : ""}`;
  const result = await sendSession({ sessionId, prompt });
  return (result.session as SessionRecord) ?? locateSession(sessionId).session;
}

export async function cancelSession(sessionId: string): Promise<SessionRecord> {
  const located = locateSession(sessionId);
  const adapter = resolveAdapter(located.session.agent);
  await adapter.cancel({
    sessionId,
    nativeSessionId: located.session.native_session_id,
    cwd: located.project.path,
    agent: located.session.agent,
    pid: located.session.pid,
  });
  if (located.session.pid) await killProcessTree(located.session.pid);
  return withDb(located.project, (db) => {
    const session = getSession(db, sessionId);
    if (session.status === "running" || session.status === "blocked_needs_input") {
      session.status = "canceled";
    }
    session.pid = null;
    session.last_action = "cancel";
    session.last_active_at = nowIso();
    updateSession(db, session);
    if (session.run_id) finishRun(db, session.run_id, "canceled");
    return session;
  });
}

export async function closeSession(sessionId: string, complete = false): Promise<SessionRecord> {
  const located = locateSession(sessionId);
  const adapter = resolveAdapter(located.session.agent);
  await adapter.close({
    sessionId,
    nativeSessionId: located.session.native_session_id,
    cwd: located.project.path,
    agent: located.session.agent,
    pid: located.session.pid,
  });
  return withDb(located.project, (db) => {
    const session = getSession(db, sessionId);
    if (complete && (session.status === "idle" || session.status === "blocked_needs_input")) {
      session.status = "completed";
    }
    session.pid = null;
    session.last_action = complete ? "close_complete" : "close";
    session.last_active_at = nowIso();
    updateSession(db, session);
    return session;
  });
}

export async function cancelRunningSessions(project: ProjectRecord): Promise<number> {
  const dbPath = projectSessionsDbPath(project.path);
  if (!fs.existsSync(dbPath)) return 0;
  const db = openSessionsDb(dbPath, true);
  let running: SessionRecord[] = [];
  try {
    running = listSessions(db, { status: "running" });
  } finally {
    db.close();
  }
  for (const session of running) {
    await cancelSession(session.session_id);
  }
  return running.length;
}
