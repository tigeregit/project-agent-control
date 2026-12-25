import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { atomicWriteFile, atomicWriteJson } from "./fs-atomic.js";
import { assertSlug, newProjectId, nowIso } from "./ids.js";
import {
  ensureDir,
  pacHome,
  projectArtifactsPath,
  projectManifestPath,
  projectPacDir,
  projectSessionsDbPath,
  realpathSafe,
  registryPath,
  trashDir,
} from "./paths.js";
import { openSqlite, type SqliteDb } from "./sqlite.js";
import { parseYaml, stringifyYaml, type YamlMap } from "./yaml.js";
import type { ProjectDefaults, ProjectRecord, ProjectStatus } from "./types.js";
import { initSessionsDb } from "./session-store.js";
import {
  ensureProjectGuidance,
  injectProjectSkills,
  isGlobalReaderInstalled,
  removeInjectedProjectSkills,
} from "./skills.js";

const REGISTRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  path TEXT NOT NULL,
  real_path TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT 'coding',
  status TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  defaults_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  previous_paths_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trash (
  trash_id TEXT PRIMARY KEY,
  project_id TEXT,
  slug TEXT,
  original_path TEXT,
  trash_path TEXT,
  deleted_at TEXT,
  metadata_json TEXT
);
`;

function openRegistry(): SqliteDb {
  ensureDir(pacHome());
  const db = openSqlite(registryPath());
  db.exec(REGISTRY_SCHEMA);
  return db;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToProject(row: Record<string, unknown>): ProjectRecord {
  return {
    project_id: String(row.project_id),
    slug: String(row.slug),
    title: String(row.title),
    path: String(row.path),
    real_path: String(row.real_path),
    domain: String(row.domain ?? "coding"),
    status: String(row.status) as ProjectStatus,
    tags: parseJson<string[]>(String(row.tags_json ?? "[]"), []),
    defaults: parseJson<ProjectDefaults>(String(row.defaults_json ?? "{}"), {}),
    notes: String(row.notes ?? ""),
    previous_paths: parseJson<string[]>(String(row.previous_paths_json ?? "[]"), []),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function manifestFromProject(project: ProjectRecord): YamlMap {
  return {
    schema_version: 1,
    project_id: project.project_id,
    slug: project.slug,
    title: project.title,
    domain: project.domain,
    status: project.status === "missing" ? "active" : project.status,
    created_at: project.created_at,
    updated_at: project.updated_at,
    tags: project.tags,
    defaults: {
      agent: project.defaults.agent ?? "codex",
      model: project.defaults.model ?? "",
      reasoning_level: project.defaults.reasoning_level ?? "medium",
      permission_profile: project.defaults.permission_profile ?? "workspace-write",
    },
    notes: project.notes,
    previous_paths: project.previous_paths,
  };
}

export function writeProjectManifest(project: ProjectRecord): void {
  atomicWriteFile(projectManifestPath(project.path), stringifyYaml(manifestFromProject(project)));
}

export function readProjectManifest(projectRoot: string): YamlMap {
  const file = projectManifestPath(projectRoot);
  return parseYaml(fs.readFileSync(file, "utf8"));
}

function liveStatus(project: ProjectRecord): ProjectRecord {
  if (project.status === "deleted") return project;
  if (!fs.existsSync(project.path)) {
    return { ...project, status: "missing" };
  }
  return project;
}

export function listAllProjects(): ProjectRecord[] {
  const db = openRegistry();
  try {
    const rows = db.prepare("SELECT * FROM projects").all() as Record<string, unknown>[];
    return rows.map(rowToProject).map(liveStatus);
  } finally {
    db.close();
  }
}

export function listProjects(options: {
  status?: string;
  tag?: string;
  sort?: string;
  limit?: number;
} = {}): ProjectRecord[] {
  const db = openRegistry();
  try {
    const rows = db.prepare("SELECT * FROM projects WHERE status != 'deleted'").all() as Record<
      string,
      unknown
    >[];
    let projects = rows.map(rowToProject).map(liveStatus);
    if (options.status) {
      projects = projects.filter((project) => project.status === options.status);
    } else {
      projects = projects.filter((project) => project.status !== "archived");
    }
    if (options.tag) {
      projects = projects.filter((project) => project.tags.includes(options.tag!));
    }
    if (options.sort === "name") {
      projects.sort((a, b) => a.slug.localeCompare(b.slug));
    } else {
      projects.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }
    if (options.limit && options.limit > 0) {
      projects = projects.slice(0, options.limit);
    }
    return projects;
  } finally {
    db.close();
  }
}

export function getProject(idOrSlug: string): ProjectRecord {
  const db = openRegistry();
  try {
    const row = db
      .prepare("SELECT * FROM projects WHERE project_id = ? OR slug = ?")
      .get(idOrSlug, idOrSlug) as Record<string, unknown> | undefined;
    if (!row) {
      throw new Error(`Project not found: ${idOrSlug}`);
    }
    return liveStatus(rowToProject(row));
  } finally {
    db.close();
  }
}

function upsertProject(project: ProjectRecord): void {
  const db = openRegistry();
  try {
    db.prepare(
      `INSERT INTO projects (
        project_id, slug, title, path, real_path, domain, status, tags_json, defaults_json,
        notes, previous_paths_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        slug=excluded.slug,
        title=excluded.title,
        path=excluded.path,
        real_path=excluded.real_path,
        domain=excluded.domain,
        status=excluded.status,
        tags_json=excluded.tags_json,
        defaults_json=excluded.defaults_json,
        notes=excluded.notes,
        previous_paths_json=excluded.previous_paths_json,
        updated_at=excluded.updated_at`,
    ).run(
      project.project_id,
      project.slug,
      project.title,
      project.path,
      project.real_path,
      project.domain,
      project.status,
      JSON.stringify(project.tags),
      JSON.stringify(project.defaults),
      project.notes,
      JSON.stringify(project.previous_paths),
      project.created_at,
      project.updated_at,
    );
  } finally {
    db.close();
  }
}

export interface CreateProjectOptions {
  slug: string;
  path?: string;
  title?: string;
  domain?: string;
  tags?: string[];
  notes?: string;
  gitInit?: boolean;
  adopt?: boolean;
  noSkills?: boolean;
  projectSkills?: boolean;
  defaults?: ProjectDefaults;
}

export function createProject(options: CreateProjectOptions): ProjectRecord {
  assertSlug(options.slug);
  const target = path.resolve(options.path ?? path.join(process.cwd(), options.slug));
  const exists = fs.existsSync(target);
  if (exists) {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) {
      throw new Error(`Target path exists and is not a directory: ${target}`);
    }
    const alreadyInitialized = fs.existsSync(projectManifestPath(target));
    if (alreadyInitialized) {
      throw new Error(`Project already initialized at ${target}`);
    }
    if (!options.adopt) {
      throw new Error(
        `Directory already exists: ${target}. Pass --adopt to initialize it as a project.`,
      );
    }
  } else {
    fs.mkdirSync(target, { recursive: true });
  }

  const now = nowIso();
  const project: ProjectRecord = {
    project_id: newProjectId(),
    slug: options.slug,
    title: options.title ?? options.slug,
    path: target,
    real_path: realpathSafe(target),
    domain: options.domain ?? "coding",
    status: "active",
    tags: options.tags ?? [],
    defaults: options.defaults ?? {
      agent: "codex",
      reasoning_level: "medium",
      permission_profile: "workspace-write",
    },
    notes: options.notes ?? "",
    previous_paths: [],
    created_at: now,
    updated_at: now,
  };

  try {
    getProject(options.slug);
    throw new Error(`Slug already registered: ${options.slug}`);
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith("Project not found")) {
      throw error;
    }
  }

  ensureDir(projectPacDir(target));
  writeProjectManifest(project);
  initSessionsDb(projectSessionsDbPath(target));
  atomicWriteJson(projectArtifactsPath(target), { artifacts: [] });
  if (shouldInjectProjectSkills(options)) {
    injectProjectSkills(target);
  } else if (!options.noSkills) {
    ensureProjectGuidance(target);
  }
  if (options.gitInit) {
    spawnSync("git", ["init"], { cwd: target, stdio: "ignore" });
  }
  upsertProject(project);
  return project;
}

export function shouldInjectProjectSkills(options: {
  noSkills?: boolean;
  projectSkills?: boolean;
} = {}): boolean {
  if (options.projectSkills) return true;
  if (options.noSkills) return false;
  return !isGlobalReaderInstalled();
}

export function searchProjects(query: string, limit = 20): ProjectRecord[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return listProjects({ limit });
  const db = openRegistry();
  try {
    const rows = db.prepare("SELECT * FROM projects WHERE status != 'deleted'").all() as Record<
      string,
      unknown
    >[];
    const scored = rows
      .map(rowToProject)
      .map(liveStatus)
      .map((project) => {
        const hay = [
          project.slug,
          project.title,
          project.notes,
          project.domain,
          project.tags.join(" "),
          project.path,
        ]
          .join(" ")
          .toLowerCase();
        let score = hay.includes(needle) ? 2 : 0;
        if (project.slug === needle) score += 5;
        try {
          if (fs.existsSync(projectSessionsDbPath(project.path))) {
            const sdb = openSqlite(projectSessionsDbPath(project.path), { readOnly: true });
            try {
              const sessions = sdb
                .prepare(
                  "SELECT title, summary FROM sessions WHERE deleted_at IS NULL ORDER BY last_active_at DESC LIMIT 20",
                )
                .all() as Array<{ title: string; summary: string | null }>;
              for (const session of sessions) {
                const text = `${session.title ?? ""} ${session.summary ?? ""}`.toLowerCase();
                if (text.includes(needle)) score += 1;
              }
            } finally {
              sdb.close();
            }
          }
        } catch {
          // Ignore unreadable project DBs during search.
        }
        return { project, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.project.updated_at.localeCompare(a.project.updated_at));
    return scored.slice(0, limit).map((item) => item.project);
  } finally {
    db.close();
  }
}

export function inspectProject(idOrSlug: string): Record<string, unknown> {
  const project = getProject(idOrSlug);
  let sessionCounts: Record<string, number> = {};
  let recentSessions: unknown[] = [];
  const dbPath = projectSessionsDbPath(project.path);
  if (fs.existsSync(dbPath)) {
    const db = openSqlite(dbPath, { readOnly: true });
    try {
      const rows = db
        .prepare(
          "SELECT status, COUNT(*) AS n FROM sessions WHERE deleted_at IS NULL GROUP BY status",
        )
        .all() as Array<{ status: string; n: number }>;
      sessionCounts = Object.fromEntries(rows.map((row) => [row.status, Number(row.n)]));
      recentSessions = db
        .prepare(
          `SELECT session_id, agent, title, status, summary, last_active_at
           FROM sessions WHERE deleted_at IS NULL
           ORDER BY last_active_at DESC LIMIT 8`,
        )
        .all();
    } finally {
      db.close();
    }
  }
  let artifacts: unknown = { artifacts: [] };
  try {
    artifacts = JSON.parse(fs.readFileSync(projectArtifactsPath(project.path), "utf8"));
  } catch {
    artifacts = { artifacts: [] };
  }
  return {
    ...project,
    session_counts: sessionCounts,
    recent_sessions: recentSessions,
    artifacts,
  };
}

function countRunningSessions(project: ProjectRecord): number {
  const dbPath = projectSessionsDbPath(project.path);
  if (!fs.existsSync(dbPath)) return 0;
  const db = openSqlite(dbPath, { readOnly: true });
  try {
    const row = db
      .prepare(
        "SELECT COUNT(*) AS n FROM sessions WHERE status = 'running' AND deleted_at IS NULL",
      )
      .get() as { n: number };
    return Number(row.n);
  } finally {
    db.close();
  }
}

export function moveProject(idOrSlug: string, newPath: string, stopSessions = false): ProjectRecord {
  const project = getProject(idOrSlug);
  if (project.status === "deleted") {
    throw new Error("Cannot move a deleted project.");
  }
  const running = countRunningSessions(project);
  if (running > 0 && !stopSessions) {
    throw new Error(
      `Refusing to move: ${running} session(s) still running. Cancel them or pass --stop-sessions.`,
    );
  }
  const dest = path.resolve(newPath);
  if (fs.existsSync(dest)) {
    throw new Error(`Destination already exists: ${dest}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(project.path, dest);
  const updated: ProjectRecord = {
    ...project,
    previous_paths: [...project.previous_paths, project.path],
    path: dest,
    real_path: realpathSafe(dest),
    status: project.status === "missing" ? "active" : project.status,
    updated_at: nowIso(),
  };
  writeProjectManifest(updated);
  upsertProject(updated);
  return updated;
}

export function renameProject(
  idOrSlug: string,
  updates: { slug?: string; title?: string },
): ProjectRecord {
  const project = getProject(idOrSlug);
  if (updates.slug) {
    assertSlug(updates.slug);
    if (updates.slug !== project.slug) {
      try {
        getProject(updates.slug);
        throw new Error(`Slug already registered: ${updates.slug}`);
      } catch (error) {
        if (error instanceof Error && !error.message.startsWith("Project not found")) {
          throw error;
        }
      }
    }
  }
  const updated: ProjectRecord = {
    ...project,
    slug: updates.slug ?? project.slug,
    title: updates.title ?? project.title,
    updated_at: nowIso(),
  };
  writeProjectManifest(updated);
  upsertProject(updated);
  return updated;
}

export function archiveProject(idOrSlug: string): ProjectRecord {
  const project = getProject(idOrSlug);
  const dbPath = projectSessionsDbPath(project.path);
  if (fs.existsSync(dbPath)) {
    const db = openSqlite(dbPath);
    try {
      db.prepare(
        `UPDATE sessions SET status = CASE
            WHEN status IN ('running', 'idle', 'blocked_needs_input', 'created', 'failed') THEN 'completed'
            ELSE status
          END,
          last_active_at = ?
         WHERE deleted_at IS NULL`,
      ).run(nowIso());
    } finally {
      db.close();
    }
  }
  const updated: ProjectRecord = {
    ...project,
    status: "archived",
    updated_at: nowIso(),
  };
  writeProjectManifest(updated);
  upsertProject(updated);
  return updated;
}

export function deleteProject(
  idOrSlug: string,
  options: { purge?: boolean; confirm?: string } = {},
): Record<string, unknown> {
  const project = getProject(idOrSlug);
  if (options.purge) {
    if (options.confirm !== project.slug) {
      throw new Error(`--purge requires --confirm ${project.slug}`);
    }
    if (fs.existsSync(project.path)) {
      fs.rmSync(project.path, { recursive: true, force: true });
    }
    const db = openRegistry();
    try {
      db.prepare("UPDATE projects SET status = 'deleted', updated_at = ? WHERE project_id = ?").run(
        nowIso(),
        project.project_id,
      );
    } finally {
      db.close();
    }
    return { purged: true, project_id: project.project_id, slug: project.slug };
  }

  ensureDir(trashDir());
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const trashPath = path.join(trashDir(), `${stamp}-${project.slug}`);
  if (fs.existsSync(project.path)) {
    fs.renameSync(project.path, trashPath);
  }
  const db = openRegistry();
  try {
    db.prepare(
      `INSERT INTO trash (trash_id, project_id, slug, original_path, trash_path, deleted_at, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `${stamp}-${project.slug}`,
      project.project_id,
      project.slug,
      project.path,
      trashPath,
      nowIso(),
      JSON.stringify(project),
    );
    db.prepare(
      "UPDATE projects SET status = 'deleted', path = ?, real_path = ?, updated_at = ? WHERE project_id = ?",
    ).run(trashPath, trashPath, nowIso(), project.project_id);
  } finally {
    db.close();
  }
  return {
    soft_deleted: true,
    project_id: project.project_id,
    slug: project.slug,
    trash_path: trashPath,
  };
}

export function touchProject(projectId: string): void {
  const db = openRegistry();
  try {
    db.prepare("UPDATE projects SET updated_at = ? WHERE project_id = ?").run(nowIso(), projectId);
  } finally {
    db.close();
  }
}

export function syncProjectSkills(idOrSlug: string): { project: ProjectRecord; written: string[] } {
  const project = getProject(idOrSlug);
  const written = injectProjectSkills(project.path);
  return { project, written };
}

export function removeProjectSkills(idOrSlug: string): {
  project: ProjectRecord;
  removed: string[];
  missing: string[];
} {
  const project = getProject(idOrSlug);
  if (project.status === "deleted") {
    throw new Error("Cannot remove skills from a deleted project.");
  }
  const result = removeInjectedProjectSkills(project.path);
  return { project, ...result };
}
