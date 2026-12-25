import { DatabaseSync, type DatabaseSyncOptions } from "node:sqlite";
import { suppressSqliteExperimentalWarning } from "./warnings.js";

suppressSqliteExperimentalWarning();

export type SqliteDb = DatabaseSync;

export function openSqlite(
  filePath: string,
  options: { readOnly?: boolean } = {},
): DatabaseSync {
  const opts: DatabaseSyncOptions = {};
  if (options.readOnly) {
    opts.readOnly = true;
  }
  const db = new DatabaseSync(filePath, opts);
  if (!options.readOnly) {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
  } else {
    db.exec("PRAGMA query_only = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
  }
  return db;
}

export function sqliteVersion(db: DatabaseSync): string {
  const row = db.prepare("SELECT sqlite_version() AS v").get() as { v: string };
  return row.v;
}

export function detectFts5Trigram(db: DatabaseSync): {
  fts5: boolean;
  trigram: boolean;
  error?: string;
} {
  try {
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS pac_fts_probe USING fts5(body)");
    db.exec("DROP TABLE IF EXISTS pac_fts_probe");
  } catch (error) {
    return {
      fts5: false,
      trigram: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  try {
    db.exec(
      "CREATE VIRTUAL TABLE IF NOT EXISTS pac_fts_trigram_probe USING fts5(body, tokenize='trigram')",
    );
    db.exec("DROP TABLE IF EXISTS pac_fts_trigram_probe");
    return { fts5: true, trigram: true };
  } catch (error) {
    return {
      fts5: true,
      trigram: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function asRows<T>(rows: unknown): T[] {
  return rows as T[];
}
