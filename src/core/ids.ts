import { randomBytes } from "node:crypto";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function encodeTime(ms: number, length: number): string {
  let value = ms;
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out = CROCKFORD[value % 32] + out;
    value = Math.floor(value / 32);
  }
  return out;
}

function encodeRandom(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += CROCKFORD[bytes[i]! % 32];
  }
  return out;
}

/** Crockford ULID (26 chars). */
export function ulid(now = Date.now()): string {
  return encodeTime(now, 10) + encodeRandom(16);
}

export function newProjectId(): string {
  return ulid();
}

export function newSessionId(): string {
  return `sess_${ulid()}`;
}

export function newRunId(): string {
  return `run_${ulid()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function assertSlug(slug: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(
      `Invalid slug "${slug}". Use lowercase letters, digits, and hyphens.`,
    );
  }
}
