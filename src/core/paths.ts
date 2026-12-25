import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function pacHome(): string {
  const override = process.env.PAC_HOME?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".pac");
}

/** User-level Agent Skills root (`~/.agents`, or `PAC_AGENTS_HOME` when set). */
export function globalAgentsHome(): string {
  const override = process.env.PAC_AGENTS_HOME?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".agents");
}

export function registryPath(): string {
  return path.join(pacHome(), "registry.sqlite");
}

export function trashDir(): string {
  return path.join(pacHome(), "trash");
}

export function jobsDir(): string {
  return path.join(pacHome(), "jobs");
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function realpathSafe(target: string): string {
  try {
    return fs.realpathSync.native
      ? fs.realpathSync.native(target)
      : fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

export function isPathInside(root: string, candidate: string): boolean {
  const resolvedRoot = realpathSafe(root);
  let resolvedCandidate: string;
  try {
    resolvedCandidate = fs.existsSync(candidate)
      ? realpathSafe(candidate)
      : path.resolve(candidate);
  } catch {
    resolvedCandidate = path.resolve(candidate);
  }
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function assertInside(root: string, candidate: string, label = "path"): void {
  if (!isPathInside(root, candidate)) {
    throw new Error(`${label} escapes the allowed root: ${candidate}`);
  }
}

export function findProjectRoot(startDir: string): string | null {
  let current = realpathSafe(startDir);
  while (true) {
    const manifest = path.join(current, ".pac", "project.yaml");
    if (fs.existsSync(manifest)) {
      const pacDir = path.join(current, ".pac");
      if (!isPathInside(current, pacDir) || !isPathInside(current, manifest)) {
        throw new Error("Project metadata path escapes the project root.");
      }
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function projectPacDir(projectRoot: string): string {
  return path.join(projectRoot, ".pac");
}

export function projectManifestPath(projectRoot: string): string {
  return path.join(projectPacDir(projectRoot), "project.yaml");
}

export function projectSessionsDbPath(projectRoot: string): string {
  return path.join(projectPacDir(projectRoot), "sessions.sqlite");
}

export function projectArtifactsPath(projectRoot: string): string {
  return path.join(projectPacDir(projectRoot), "artifacts.json");
}

export function toPosixRelative(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join("/");
}
