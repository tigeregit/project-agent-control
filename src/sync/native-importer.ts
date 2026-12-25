import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { newSessionId, nowIso } from "../core/ids.js";
import { projectSessionsDbPath, realpathSafe } from "../core/paths.js";
import { getProject } from "../core/project-store.js";
import {
  appendEvent,
  insertSession,
  listSessions,
  openSessionsDb,
} from "../core/session-store.js";
import type { SessionRecord } from "../core/types.js";

interface ImportedTurn {
  role: "user" | "assistant" | "tool" | "system";
  content: string;
}

interface NativeSessionDump {
  agent: string;
  nativeId: string;
  cwd: string | null;
  title: string;
  turns: ImportedTurn[];
  sourcePath: string;
}

function walkFiles(root: string, predicate: (file: string) => boolean, acc: string[] = []): string[] {
  if (!fs.existsSync(root)) return acc;
  const entries = fs.readdirSync(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, acc);
    } else if (predicate(full)) {
      acc.push(full);
    }
  }
  return acc;
}

function extractText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          if (typeof rec.text === "string") return rec.text;
          if (typeof rec.content === "string") return rec.content;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.text === "string") return rec.text;
    if (rec.content) return extractText(rec.content);
    if (rec.message) return extractText(rec.message);
  }
  return "";
}

function cwdMatches(candidate: string | null, projectRoot: string): boolean {
  if (!candidate) return false;
  try {
    const a = realpathSafe(candidate);
    const b = realpathSafe(projectRoot);
    return a === b || a.startsWith(b + path.sep);
  } catch {
    return path.resolve(candidate) === path.resolve(projectRoot);
  }
}

function parseJsonl(filePath: string, agent: string): NativeSessionDump | null {
  const raw = fs.readFileSync(filePath, "utf8");
  const turns: ImportedTurn[] = [];
  let cwd: string | null = null;
  let nativeId = path.basename(filePath, path.extname(filePath));
  let title = `${agent} native session`;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const payload = (parsed.payload ?? parsed) as Record<string, unknown>;
    const maybeCwd =
      (typeof payload.cwd === "string" && payload.cwd) ||
      (typeof parsed.cwd === "string" && parsed.cwd) ||
      (typeof (payload.session as Record<string, unknown> | undefined)?.cwd === "string" &&
        String((payload.session as Record<string, unknown>).cwd)) ||
      null;
    if (maybeCwd) cwd = maybeCwd;
    if (typeof payload.id === "string") nativeId = payload.id;
    if (typeof parsed.sessionId === "string") nativeId = parsed.sessionId;
    if (typeof parsed.session_id === "string") nativeId = parsed.session_id;

    const roleRaw =
      (typeof payload.role === "string" && payload.role) ||
      (typeof parsed.role === "string" && parsed.role) ||
      (typeof parsed.type === "string" && parsed.type) ||
      "";
    const text =
      extractText(payload.content) ||
      extractText(parsed.message) ||
      extractText(parsed.content) ||
      (typeof payload.text === "string" ? payload.text : "");
    if (!text.trim()) continue;
    const role: ImportedTurn["role"] =
      roleRaw.includes("user") || roleRaw === "human"
        ? "user"
        : roleRaw.includes("tool")
          ? "tool"
          : roleRaw.includes("system")
            ? "system"
            : "assistant";
    if (role === "user" && title.endsWith("native session")) {
      title = text.trim().slice(0, 80);
    }
    turns.push({ role, content: text });
  }
  if (turns.length === 0) return null;
  return { agent, nativeId, cwd, title, turns, sourcePath: filePath };
}

function collectNativeSessions(): NativeSessionDump[] {
  const home = os.homedir();
  const dumps: NativeSessionDump[] = [];
  const sources: Array<{ agent: string; root: string }> = [
    { agent: "codex", root: path.join(home, ".codex", "sessions") },
    { agent: "claude", root: path.join(home, ".claude", "projects") },
    { agent: "qwen", root: path.join(home, ".qwen", "projects") },
    { agent: "zcode", root: path.join(home, ".zcode", "sessions") },
  ];
  const extraCodex = process.env.PAC_NATIVE_CODEX_DIR;
  const extraClaude = process.env.PAC_NATIVE_CLAUDE_DIR;
  const extraQwen = process.env.PAC_NATIVE_QWEN_DIR;
  if (extraCodex) sources.push({ agent: "codex", root: extraCodex });
  if (extraClaude) sources.push({ agent: "claude", root: extraClaude });
  if (extraQwen) sources.push({ agent: "qwen", root: extraQwen });

  for (const source of sources) {
    const files = walkFiles(source.root, (file) => file.endsWith(".jsonl") || file.endsWith(".json"));
    for (const file of files) {
      const dump = parseJsonl(file, source.agent);
      if (dump) dumps.push(dump);
    }
  }
  return dumps;
}

export function syncNativeSessions(projectIdOrSlug: string): {
  imported: number;
  skipped: number;
  sessions: string[];
} {
  const project = getProject(projectIdOrSlug);
  const db = openSessionsDb(projectSessionsDbPath(project.path));
  const importedIds: string[] = [];
  let skipped = 0;
  try {
    const existing = new Set(
      listSessions(db, { includeDeleted: true })
        .map((session) => session.native_session_id)
        .filter(Boolean) as string[],
    );
    for (const dump of collectNativeSessions()) {
      if (!cwdMatches(dump.cwd, project.path)) {
        skipped += 1;
        continue;
      }
      if (existing.has(dump.nativeId)) {
        skipped += 1;
        continue;
      }
      const now = nowIso();
      const session: SessionRecord = {
        session_id: newSessionId(),
        project_id: project.project_id,
        title: dump.title,
        agent: dump.agent,
        adapter: dump.agent === "zcode" ? "zcode-cli" : "acpx",
        model: null,
        reasoning_level: null,
        permission_profile: null,
        native_session_id: dump.nativeId,
        acpx_scope_key: null,
        parent_session_id: null,
        referenced_sessions: [],
        status: "completed",
        block_reason: null,
        summary: dump.turns.at(-1)?.content.slice(0, 240) ?? dump.title,
        touched_files: [],
        artifacts: [],
        last_action: "sync-native",
        pid: null,
        run_id: null,
        created_at: now,
        last_active_at: now,
        deleted_at: null,
      };
      insertSession(db, session);
      dump.turns.forEach((turn, index) => {
        appendEvent(db, {
          session_id: session.session_id,
          turn_index: index + 1,
          role: turn.role,
          kind: turn.role === "user" ? "user_prompt" : "assistant_message",
          content: turn.content,
          payload_json: JSON.stringify({ source: dump.sourcePath, native_id: dump.nativeId }),
        });
      });
      importedIds.push(session.session_id);
      existing.add(dump.nativeId);
    }
  } finally {
    db.close();
  }
  return { imported: importedIds.length, skipped, sessions: importedIds };
}
