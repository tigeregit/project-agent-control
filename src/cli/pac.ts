#!/usr/bin/env node
import fs from "node:fs";
import { suppressSqliteExperimentalWarning } from "../core/warnings.js";
import { flagBool, flagNumber, flagString, parseArgv } from "../core/args.js";
import { parseList, printError, printJson, printTable } from "../core/output.js";
import { packageVersion } from "../core/version.js";
import { runDoctor } from "../core/doctor.js";
import {
  archiveProject,
  createProject,
  deleteProject,
  inspectProject,
  listProjects,
  moveProject,
  renameProject,
  searchProjects,
  removeProjectSkills,
  syncProjectSkills,
} from "../core/project-store.js";
import {
  approveSession,
  cancelRunningSessions,
  cancelSession,
  closeSession,
  createSession,
  deleteSession,
  getSessionStatus,
  listProjectSessions,
  renameSession,
  runWorker,
  sendSession,
  waitForSession,
} from "../core/runtime.js";
import { getProject } from "../core/project-store.js";
import { installGlobalReaderSkill, removeGlobalReaderSkill } from "../core/skills.js";
import { syncNativeSessions } from "../sync/native-importer.js";

suppressSqliteExperimentalWarning();

const HELP = `pac — Project Agent Control

Usage:
  pac [--json] <command> [options]

Project commands:
  pac project create <slug> [--path <dir>] [--title <name>] [--domain coding|design|research|ops]
                            [--tags a,b] [--git-init] [--adopt] [--no-skills] [--project-skills]
  pac project list [--status active|archived|missing] [--tag <t>] [--sort recent|name] [--limit N]
  pac project search <query> [--limit N]
  pac project inspect <id|slug>
  pac project move <id|slug> <new_path> [--stop-sessions]
  pac project rename <id|slug> [--slug <s2>] [--title <t2>]
  pac project archive <id|slug>
  pac project delete <id|slug> [--purge --confirm <slug>]
  pac project init-skills <id|slug>
  pac project sync-skills <id|slug>
  pac project remove-skills <id|slug>

Skills commands:
  pac skills install-reader --global
  pac skills remove-reader --global

Session commands:
  pac session create <project> --agent <a> [--model <m>] [--level <l>] [--perm <p>]
                               [--title <t>] [--ref <sess_id,...>]
  pac session send <session_id> (--prompt "..." | --file <path>) [--async] [--timeout <seconds>]
  pac session resume <session_id> (--prompt "..." | --file <path>) [--async]
  pac session status <session_id>
  pac session wait <session_id> [--timeout <seconds>]
  pac session approve <session_id> --allow|--deny [--note "..."]
  pac session list [project] [--agent <a>] [--status <s>]
  pac session rename <session_id> --title "..."
  pac session cancel <session_id>
  pac session close <session_id> [--complete]
  pac session delete <session_id>
  pac session sync-native <project>

Other:
  pac doctor
  pac --version
  pac --help

All commands accept --json for machine-readable output.
`;

function wantsJson(flags: Record<string, string | boolean>): boolean {
  return flagBool(flags, "json");
}

function readPrompt(flags: Record<string, string | boolean>): string {
  const prompt = flagString(flags, "prompt");
  const file = flagString(flags, "file");
  if (prompt) return prompt;
  if (file) return fs.readFileSync(file, "utf8");
  throw new Error("Provide --prompt or --file.");
}

async function handleProject(args: string[], flags: Record<string, string | boolean>, json: boolean) {
  const action = args[0];
  switch (action) {
    case "create": {
      const slug = args[1];
      if (!slug) throw new Error("Usage: pac project create <slug>");
      const project = createProject({
        slug,
        path: flagString(flags, "path"),
        title: flagString(flags, "title"),
        domain: flagString(flags, "domain"),
        tags: parseList(flagString(flags, "tags")),
        gitInit: flagBool(flags, "git-init"),
        adopt: flagBool(flags, "adopt"),
        noSkills: flagBool(flags, "no-skills"),
        projectSkills: flagBool(flags, "project-skills"),
      });
      if (json) printJson({ ok: true, project });
      else process.stdout.write(`Created project ${project.slug} at ${project.path}\n`);
      return;
    }
    case "list": {
      const projects = listProjects({
        status: flagString(flags, "status"),
        tag: flagString(flags, "tag"),
        sort: flagString(flags, "sort"),
        limit: flagString(flags, "limit") ? flagNumber(flags, "limit", 50) : undefined,
      });
      if (json) printJson({ ok: true, projects });
      else {
        printTable(
          ["slug", "status", "domain", "path"],
          projects.map((project) => [project.slug, project.status, project.domain, project.path]),
        );
      }
      return;
    }
    case "search": {
      const query = args.slice(1).join(" ");
      if (!query) throw new Error("Usage: pac project search <query>");
      const projects = searchProjects(query, flagNumber(flags, "limit", 20));
      if (json) printJson({ ok: true, projects });
      else {
        printTable(
          ["slug", "title", "status", "path"],
          projects.map((project) => [project.slug, project.title, project.status, project.path]),
        );
      }
      return;
    }
    case "inspect": {
      const id = args[1];
      if (!id) throw new Error("Usage: pac project inspect <id|slug>");
      const detail = inspectProject(id);
      if (json) printJson({ ok: true, project: detail });
      else printJson(detail);
      return;
    }
    case "move": {
      const id = args[1];
      const dest = args[2];
      if (!id || !dest) throw new Error("Usage: pac project move <id|slug> <new_path>");
      if (flagBool(flags, "stop-sessions")) {
        await cancelRunningSessions(getProject(id));
      }
      const project = moveProject(id, dest, flagBool(flags, "stop-sessions"));
      if (json) printJson({ ok: true, project });
      else process.stdout.write(`Moved ${project.slug} to ${project.path}\n`);
      return;
    }
    case "rename": {
      const id = args[1];
      if (!id) throw new Error("Usage: pac project rename <id|slug> [--slug <s2>] [--title <t2>]");
      const project = renameProject(id, {
        slug: flagString(flags, "slug"),
        title: flagString(flags, "title"),
      });
      if (json) printJson({ ok: true, project });
      else process.stdout.write(`Renamed project to ${project.slug}\n`);
      return;
    }
    case "archive": {
      const id = args[1];
      if (!id) throw new Error("Usage: pac project archive <id|slug>");
      await cancelRunningSessions(getProject(id));
      const project = archiveProject(id);
      if (json) printJson({ ok: true, project });
      else process.stdout.write(`Archived ${project.slug}\n`);
      return;
    }
    case "delete": {
      const id = args[1];
      if (!id) throw new Error("Usage: pac project delete <id|slug>");
      await cancelRunningSessions(getProject(id));
      const result = deleteProject(id, {
        purge: flagBool(flags, "purge"),
        confirm: flagString(flags, "confirm"),
      });
      if (json) printJson({ ok: true, ...result });
      else printJson(result);
      return;
    }
    case "init-skills":
    case "sync-skills": {
      const id = args[1];
      if (!id) throw new Error(`Usage: pac project ${action} <id|slug>`);
      const result = syncProjectSkills(id);
      if (json) printJson({ ok: true, ...result });
      else process.stdout.write(`Synced skills for ${result.project.slug}\n`);
      return;
    }
    case "remove-skills": {
      const id = args[1];
      if (!id) throw new Error("Usage: pac project remove-skills <id|slug>");
      const result = removeProjectSkills(id);
      if (json) printJson({ ok: true, ...result });
      else {
        process.stdout.write(
          `Removed ${result.removed.length} injected skill director${
            result.removed.length === 1 ? "y" : "ies"
          } from ${result.project.slug}\n`,
        );
      }
      return;
    }
    default:
      throw new Error(`Unknown project command: ${action ?? ""}`);
  }
}

function handleSkills(args: string[], flags: Record<string, string | boolean>, json: boolean) {
  const action = args[0];
  if (!flagBool(flags, "global")) {
    throw new Error(`Usage: pac skills ${action ?? "<install-reader|remove-reader>"} --global`);
  }
  switch (action) {
    case "install-reader": {
      const result = installGlobalReaderSkill();
      if (json) printJson({ ok: true, ...result });
      else process.stdout.write(`Installed project-session-reader at ${result.path}\n`);
      return;
    }
    case "remove-reader": {
      const result = removeGlobalReaderSkill();
      if (json) printJson({ ok: true, ...result });
      else if (result.removed) {
        process.stdout.write(`Removed project-session-reader from ${result.path}\n`);
      } else {
        process.stdout.write(`project-session-reader is not installed at ${result.path}\n`);
      }
      return;
    }
    default:
      throw new Error(`Unknown skills command: ${action ?? ""}`);
  }
}

async function handleSession(args: string[], flags: Record<string, string | boolean>, json: boolean) {
  const action = args[0];
  switch (action) {
    case "create": {
      const project = args[1];
      const agent = flagString(flags, "agent");
      if (!project || !agent) {
        throw new Error("Usage: pac session create <project> --agent <a>");
      }
      const session = createSession({
        project,
        agent,
        model: flagString(flags, "model"),
        level: flagString(flags, "level"),
        perm: flagString(flags, "perm"),
        title: flagString(flags, "title"),
        refs: parseList(flagString(flags, "ref")),
      });
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`Created session ${session.session_id} (${session.agent})\n`);
      return;
    }
    case "send":
    case "resume": {
      const sessionId = args[1];
      if (!sessionId) throw new Error(`Usage: pac session ${action} <session_id> --prompt "..."`);
      const timeoutSec = flagString(flags, "timeout")
        ? flagNumber(flags, "timeout", 900)
        : undefined;
      const result = await sendSession({
        sessionId,
        prompt: readPrompt(flags),
        async: flagBool(flags, "async"),
        timeoutMs: timeoutSec ? timeoutSec * 1000 : undefined,
      });
      if (json) printJson({ ok: true, ...result });
      else if (result.async) {
        process.stdout.write(`Started run ${String(result.run_id)} for ${sessionId}\n`);
      } else {
        const session = result.session as { status: string; summary: string | null };
        process.stdout.write(`Session ${sessionId} -> ${session.status}\n${session.summary ?? ""}\n`);
      }
      return;
    }
    case "status": {
      const sessionId = args[1];
      if (!sessionId) throw new Error("Usage: pac session status <session_id>");
      const session = getSessionStatus(sessionId);
      if (json) printJson({ ok: true, session });
      else {
        process.stdout.write(
          `${session.session_id}  ${session.status}  ${session.agent}  ${session.title}\n${session.summary ?? ""}\n`,
        );
      }
      return;
    }
    case "wait": {
      const sessionId = args[1];
      if (!sessionId) throw new Error("Usage: pac session wait <session_id>");
      const timeout = flagNumber(flags, "timeout", 120) * 1000;
      const session = await waitForSession(sessionId, timeout);
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`${session.session_id}  ${session.status}\n${session.summary ?? ""}\n`);
      return;
    }
    case "approve": {
      const sessionId = args[1];
      if (!sessionId) throw new Error("Usage: pac session approve <session_id> --allow|--deny");
      const allow = flagBool(flags, "allow");
      const deny = flagBool(flags, "deny");
      if (allow === deny) throw new Error("Pass exactly one of --allow or --deny.");
      const session = await approveSession(sessionId, allow, flagString(flags, "note"));
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`Session ${sessionId} -> ${session.status}\n`);
      return;
    }
    case "list": {
      const sessions = listProjectSessions(args[1], {
        agent: flagString(flags, "agent"),
        status: flagString(flags, "status"),
      });
      if (json) printJson({ ok: true, sessions });
      else {
        printTable(
          ["session_id", "project", "agent", "status", "title"],
          sessions.map((session) => [
            session.session_id,
            session.project_slug,
            session.agent,
            session.status,
            session.title,
          ]),
        );
      }
      return;
    }
    case "rename": {
      const sessionId = args[1];
      const title = flagString(flags, "title");
      if (!sessionId || !title) throw new Error('Usage: pac session rename <session_id> --title "..."');
      const session = renameSession(sessionId, title);
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`Renamed ${session.session_id}\n`);
      return;
    }
    case "cancel": {
      const sessionId = args[1];
      if (!sessionId) throw new Error("Usage: pac session cancel <session_id>");
      const session = await cancelSession(sessionId);
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`Canceled ${session.session_id}\n`);
      return;
    }
    case "close": {
      const sessionId = args[1];
      if (!sessionId) throw new Error("Usage: pac session close <session_id> [--complete]");
      const session = await closeSession(sessionId, flagBool(flags, "complete"));
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`Closed ${session.session_id} (${session.status})\n`);
      return;
    }
    case "delete": {
      const sessionId = args[1];
      if (!sessionId) throw new Error("Usage: pac session delete <session_id>");
      const session = deleteSession(sessionId);
      if (json) printJson({ ok: true, session });
      else process.stdout.write(`Deleted ${session.session_id}\n`);
      return;
    }
    case "sync-native": {
      const project = args[1];
      if (!project) throw new Error("Usage: pac session sync-native <project>");
      const result = syncNativeSessions(project);
      if (json) printJson({ ok: true, ...result });
      else process.stdout.write(`Imported ${result.imported} native session(s)\n`);
      return;
    }
    case "_worker": {
      const job = flagString(flags, "job");
      if (!job) throw new Error("Missing --job");
      await runWorker(job);
      return;
    }
    default:
      throw new Error(`Unknown session command: ${action ?? ""}`);
  }
}

async function main(): Promise<void> {
  const parsed = parseArgv(process.argv.slice(2));
  const json = wantsJson(parsed.flags);
  if (flagBool(parsed.flags, "version") || parsed._[0] === "version") {
    process.stdout.write(`${packageVersion()}\n`);
    return;
  }
  if (parsed._.length === 0 || flagBool(parsed.flags, "help") || parsed._[0] === "help") {
    process.stdout.write(HELP);
    return;
  }
  const command = parsed._[0];
  const rest = parsed._.slice(1);
  try {
    if (command === "doctor") {
      const report = await runDoctor();
      if (json) printJson(report);
      else {
        process.stdout.write(`pac doctor  platform=${report.platform} arch=${report.arch}\n`);
        for (const check of report.checks) {
          const mark = check.ok ? "ok" : check.required ? "FAIL" : "warn";
          process.stdout.write(`  [${mark}] ${check.name}: ${check.detail}\n`);
          if (check.hint) process.stdout.write(`         ${check.hint}\n`);
        }
      }
      if (!report.ok) process.exitCode = 1;
      return;
    }
    if (command === "project") {
      await handleProject(rest, parsed.flags, json);
      return;
    }
    if (command === "skills") {
      handleSkills(rest, parsed.flags, json);
      return;
    }
    if (command === "session") {
      await handleSession(rest, parsed.flags, json);
      return;
    }
    throw new Error(`Unknown command: ${command}`);
  } catch (error) {
    printError(error, json);
  }
}

await main();
