#!/usr/bin/env node
/**
 * Zero-dependency Agent Skills validator for skills/<name>/SKILL.md.
 * Checks frontmatter, naming, metadata.version, relative links, and pure English.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsRoot = path.join(repoRoot, "skills");
const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const packageVersion = String(packageJson.version ?? "");

const CJK_RE =
  /[\u1100-\u11FF\u2E80-\u2EFF\u2F00-\u2FDF\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3100-\u312F\u3130-\u318F\u31A0-\u31BF\u31C0-\u31EF\u31F0-\u31FF\u3200-\u32FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/u;

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LINK_RE = /!?\[[^\]]*]\(([^)]+)\)/g;

const errors = [];

function fail(message) {
  errors.push(message);
}

function walkFiles(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, files);
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function parseScalar(raw) {
  const text = raw.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

function parseFrontmatter(source, filePath) {
  const normalized = source.replace(/^\uFEFF/, "");
  if (!normalized.startsWith("---\n") && !normalized.startsWith("---\r\n")) {
    fail(`${filePath}: missing YAML frontmatter opening ---`);
    return null;
  }
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    fail(`${filePath}: missing YAML frontmatter closing ---`);
    return null;
  }

  const data = {};
  let currentMap = null;
  for (const rawLine of match[1].split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trimStart().startsWith("#")) continue;
    const indented = /^\s+/.test(rawLine);
    const line = rawLine.trim();
    const colon = line.indexOf(":");
    if (colon === -1) {
      fail(`${filePath}: invalid YAML frontmatter line: ${rawLine}`);
      return null;
    }
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();
    if (!indented) {
      currentMap = null;
      if (rest === "") {
        data[key] = {};
        currentMap = data[key];
      } else {
        data[key] = parseScalar(rest);
      }
      continue;
    }
    if (!currentMap || typeof currentMap !== "object" || Array.isArray(currentMap)) {
      fail(`${filePath}: nested YAML key ${key} is not under a map`);
      return null;
    }
    currentMap[key] = parseScalar(rest);
  }
  return data;
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function checkRelativeLinks(skillDir, markdownPath, source) {
  for (const match of source.matchAll(LINK_RE)) {
    let href = match[1].trim();
    if (!href || href.startsWith("#")) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    href = href.replace(/^<|>$/g, "").split(/\s+/)[0] ?? href;
    const withoutHash = href.split("#")[0];
    if (!withoutHash) continue;
    const resolved = path.resolve(path.dirname(markdownPath), withoutHash);
    if (!isInside(skillDir, resolved)) {
      fail(`${markdownPath}: relative link escapes the skill directory: ${href}`);
      continue;
    }
    if (!fs.existsSync(resolved)) {
      fail(`${markdownPath}: relative link does not resolve: ${href}`);
    }
  }
}

function validateSkill(skillDir) {
  const dirName = path.basename(skillDir);
  const skillFile = path.join(skillDir, "SKILL.md");
  if (!fs.existsSync(skillFile)) {
    fail(`${skillDir}: missing SKILL.md`);
    return;
  }

  const source = fs.readFileSync(skillFile, "utf8");
  const data = parseFrontmatter(source, skillFile);
  if (!data) return;

  const name = typeof data.name === "string" ? data.name : "";
  const description = typeof data.description === "string" ? data.description : "";

  if (!name) fail(`${skillFile}: required field name is missing`);
  if (!description) fail(`${skillFile}: required field description is missing or empty`);

  if (name) {
    if (name.length > 64) fail(`${skillFile}: name exceeds 64 characters`);
    if (!NAME_RE.test(name)) {
      fail(
        `${skillFile}: name must be lowercase alphanumeric plus hyphens, with no leading, trailing, or consecutive hyphens`,
      );
    }
    if (name !== dirName) {
      fail(`${skillFile}: name "${name}" must match parent directory "${dirName}"`);
    }
  }

  if (description.length > 1024) {
    fail(`${skillFile}: description exceeds 1024 characters`);
  }

  if (data.compatibility !== undefined) {
    if (typeof data.compatibility !== "string" || data.compatibility.length === 0) {
      fail(`${skillFile}: compatibility must be a non-empty string`);
    } else if (data.compatibility.length > 500) {
      fail(`${skillFile}: compatibility exceeds 500 characters`);
    }
  }

  if (data.metadata !== undefined) {
    if (typeof data.metadata !== "object" || data.metadata === null || Array.isArray(data.metadata)) {
      fail(`${skillFile}: metadata must be a string key-value map`);
    } else {
      for (const [key, value] of Object.entries(data.metadata)) {
        if (typeof value !== "string") {
          fail(`${skillFile}: metadata.${key} must be a string`);
        }
      }
      if (data.metadata.version !== packageVersion) {
        fail(
          `${skillFile}: metadata.version "${data.metadata.version ?? ""}" must match package.json version "${packageVersion}"`,
        );
      }
    }
  } else {
    fail(`${skillFile}: metadata.version is required to match package.json version`);
  }

  const markdownFiles = walkFiles(skillDir).filter((file) => file.endsWith(".md"));
  for (const markdownPath of markdownFiles) {
    checkRelativeLinks(skillDir, markdownPath, fs.readFileSync(markdownPath, "utf8"));
  }
}

function checkPureEnglish() {
  for (const file of walkFiles(skillsRoot)) {
    const source = fs.readFileSync(file, "utf8");
    if (CJK_RE.test(source)) {
      fail(`${path.relative(repoRoot, file)}: CJK characters are not allowed in skills/**`);
    }
  }
}

if (!fs.existsSync(skillsRoot)) {
  fail("skills/ directory is missing");
} else {
  const skillDirs = fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(skillsRoot, entry.name));
  if (skillDirs.length === 0) fail("no skills found under skills/");
  for (const skillDir of skillDirs) validateSkill(skillDir);
  checkPureEnglish();
}

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`error: ${error}\n`);
  process.stderr.write(`validate:skills failed with ${errors.length} error(s)\n`);
  process.exit(1);
}

process.stdout.write(
  `validate:skills ok (${fs.readdirSync(skillsRoot).filter((name) => fs.statSync(path.join(skillsRoot, name)).isDirectory()).length} skill(s), version ${packageVersion})\n`,
);
