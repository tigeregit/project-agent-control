#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { suppressSqliteExperimentalWarning } from "../core/warnings.js";
import { flagBool, flagNumber, flagString, parseArgv } from "../core/args.js";
import { printError, printJson, printTable } from "../core/output.js";
import { packageVersion } from "../core/version.js";
import {
  findProjectRoot,
  isPathInside,
  projectSessionsDbPath,
  realpathSafe,
} from "../core/paths.js";
import { truncateChars } from "../core/sanitizer.js";
import {
  getSession,
  listEvents,
  listSessions,
  openSessionsDb,
  searchEvents,
} from "../core/session-store.js";

suppressSqliteExperimentalWarning();

const HELP = `pac-ro — project-scoped read-only session reader

Usage:
  pac-ro [--json] <command> [options]

Commands:
  pac-ro list [--agent <a>] [--limit 20]
  pac-ro search <query> [--session <id>] [--role user|assistant|tool] [--limit 8] [--max-chars 2000]
  pac-ro read <session_id> [--summary] [--turns <start>:<end>] [--artifacts]
                          [--include-tool-output] [--max-chars 6000]

Security:
  Always binds to process.cwd() and the current project's .pac/sessions.sqlite.
  Opens that database in read-only mode.
  Rejects --cwd, --project, --db, path traversal, symlink escapes, and cross-project access.

  pac-ro --version
  pac-ro --help
`;

function resolveBoundProject(flags: Record<string, string | boolean>): {
  root: string;
  dbPath: string;
} {
  if (flagString(flags, "project") || flagString(flags, "db") || flags.project === true || flags.db === true) {
    throw new Error("pac-ro does not accept --project or --db. It is bound to the current project.");
  }
  if (flagString(flags, "cwd") || flags.cwd === true) {
    throw new Error(
      "pac-ro does not accept --cwd. It always binds to the current working directory (process.cwd()).",
    );
  }
  const start = process.cwd();
  const startReal = realpathSafe(start);
  const root = findProjectRoot(startReal);
  if (!root) {
    throw new Error("No .pac/project.yaml found from the current directory.");
  }
  if (!isPathInside(root, startReal) && startReal !== root) {
    throw new Error("Working directory is outside the resolved project root.");
  }
  const dbPath = projectSessionsDbPath(root);
  if (!fs.existsSync(dbPath)) {
    throw new Error("Project sessions database is missing.");
  }
  const dbReal = realpathSafe(dbPath);
  if (!isPathInside(root, dbReal)) {
    throw new Error("sessions.sqlite resolves outside the project root.");
  }
  const pacReal = realpathSafe(path.join(root, ".pac"));
  if (!isPathInside(root, pacReal)) {
    throw new Error(".pac directory resolves outside the project root.");
  }
  return { root, dbPath: dbReal };
}

function parseTurns(spec: string | undefined): { from?: number; to?: number } {
  if (!spec) return {};
  const match = spec.match(/^(\d+):(\d+)$/);
  if (!match) throw new Error("Use --turns <start>:<end>, for example --turns 4:8");
  return { from: Number(match[1]), to: Number(match[2]) };
}

async function main(): Promise<void> {
  const parsed = parseArgv(process.argv.slice(2));
  const json = flagBool(parsed.flags, "json");
  if (flagBool(parsed.flags, "version") || parsed._[0] === "version") {
    process.stdout.write(`${packageVersion()}\n`);
    return;
  }
  if (parsed._.length === 0 || flagBool(parsed.flags, "help") || parsed._[0] === "help") {
    process.stdout.write(HELP);
    return;
  }

  try {
    const command = parsed._[0];
    const bound = resolveBoundProject(parsed.flags);
    const db = openSessionsDb(bound.dbPath, true);
    try {
      if (command === "list") {
        const limit = flagNumber(parsed.flags, "limit", 20);
        const sessions = listSessions(db, { agent: flagString(parsed.flags, "agent") }).slice(0, limit);
        const rows = sessions.map((session) => ({
          session_id: session.session_id,
          agent: session.agent,
          title: session.title,
          status: session.status,
          summary: session.summary,
          touched_files: session.touched_files,
          last_active_at: session.last_active_at,
        }));
        if (json) printJson({ ok: true, project_root: bound.root, sessions: rows });
        else {
          printTable(
            ["session_id", "agent", "status", "title"],
            rows.map((row) => [row.session_id, row.agent, row.status, row.title]),
          );
        }
        return;
      }
      if (command === "search") {
        const query = parsed._.slice(1).join(" ");
        if (!query) throw new Error("Usage: pac-ro search <query>");
        const maxChars = flagNumber(parsed.flags, "max-chars", 2000);
        const hits = searchEvents(db, query, {
          sessionId: flagString(parsed.flags, "session"),
          role: flagString(parsed.flags, "role"),
          limit: flagNumber(parsed.flags, "limit", 8),
        });
        const packed = truncateChars(JSON.stringify(hits, null, 2), maxChars);
        if (json) {
          printJson({
            ok: true,
            project_root: bound.root,
            query,
            hits,
            truncated: packed.truncated,
          });
        } else {
          process.stdout.write(`${packed.text}\n`);
        }
        return;
      }
      if (command === "read") {
        const sessionId = parsed._[1];
        if (!sessionId) throw new Error("Usage: pac-ro read <session_id>");
        if (sessionId.includes("..") || path.isAbsolute(sessionId)) {
          throw new Error("Invalid session id.");
        }
        const session = getSession(db, sessionId);
        const maxChars = flagNumber(parsed.flags, "max-chars", 6000);
        const includeTools = flagBool(parsed.flags, "include-tool-output");
        const turns = parseTurns(flagString(parsed.flags, "turns"));
        let payload: unknown;
        if (flagBool(parsed.flags, "artifacts")) {
          payload = {
            session_id: session.session_id,
            artifacts: session.artifacts,
            touched_files: session.touched_files,
          };
        } else if (turns.from !== undefined) {
          const events = listEvents(db, sessionId, { fromTurn: turns.from, toTurn: turns.to }).map(
            (event) => {
              if (!includeTools && (event.kind === "tool_result" || event.role === "tool")) {
                return { ...event, content: "[tool output collapsed]" };
              }
              return event;
            },
          );
          payload = { session_id: sessionId, turns: `${turns.from}:${turns.to}`, events };
        } else {
          payload = {
            session_id: session.session_id,
            agent: session.agent,
            title: session.title,
            status: session.status,
            summary: session.summary,
            referenced_sessions: session.referenced_sessions,
            artifacts: session.artifacts,
          };
        }
        const text = JSON.stringify(payload, null, 2);
        const packed = truncateChars(text, maxChars);
        if (json) {
          printJson({
            ok: true,
            project_root: bound.root,
            result: packed.truncated ? packed.text : payload,
            truncated: packed.truncated,
            next_cursor: packed.nextCursor ?? null,
          });
        } else {
          process.stdout.write(`${packed.text}\n`);
        }
        return;
      }
      throw new Error(`Unknown command: ${command}`);
    } finally {
      db.close();
    }
  } catch (error) {
    printError(error, json);
  }
}

await main();
