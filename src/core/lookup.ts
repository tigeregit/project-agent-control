import fs from "node:fs";
import { getProject, listAllProjects } from "./project-store.js";
import { projectSessionsDbPath } from "./paths.js";
import { getSession, openSessionsDb } from "./session-store.js";
import type { ProjectRecord, SessionRecord } from "./types.js";

export interface LocatedSession {
  project: ProjectRecord;
  dbPath: string;
  session: SessionRecord;
}

export function locateSession(sessionId: string, projectHint?: string): LocatedSession {
  const projects = projectHint ? [getProject(projectHint)] : listAllProjects();
  for (const project of projects) {
    if (project.status === "deleted") continue;
    const dbPath = projectSessionsDbPath(project.path);
    if (!fs.existsSync(dbPath)) continue;
    const db = openSessionsDb(dbPath, true);
    try {
      const session = getSession(db, sessionId);
      return { project, dbPath, session };
    } catch {
      // Keep searching other projects.
    } finally {
      db.close();
    }
  }
  throw new Error(`Session not found: ${sessionId}`);
}

export function resolveProjectForSessionCommand(
  projectOrSession: string | undefined,
): ProjectRecord | null {
  if (!projectOrSession) return null;
  try {
    return getProject(projectOrSession);
  } catch {
    return locateSession(projectOrSession).project;
  }
}
