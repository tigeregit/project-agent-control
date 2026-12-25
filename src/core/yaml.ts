/**
 * Minimal YAML subset reader/writer for `.pac/project.yaml`.
 * Supports maps, nested maps, string/number/bool scalars, and string arrays.
 */

export type YamlValue = string | number | boolean | null | YamlValue[] | YamlMap;
export interface YamlMap {
  [key: string]: YamlValue;
}

function quoteIfNeeded(value: string): string {
  if (value === "" || /[:#{}[\],&*?|<>=!%@`'"\\\n]/.test(value) || /^\s|\s$/.test(value)) {
    return JSON.stringify(value);
  }
  if (["true", "false", "null", "yes", "no"].includes(value.toLowerCase())) {
    return JSON.stringify(value);
  }
  return value;
}

function dumpValue(value: YamlValue, indent: number): string {
  const pad = "  ".repeat(indent);
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") return quoteIfNeeded(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((item) => typeof item === "string" || typeof item === "number")) {
      return `[${value.map((item) => (typeof item === "string" ? JSON.stringify(item) : String(item))).join(", ")}]`;
    }
    return value
      .map((item) => `${pad}- ${dumpValue(item, indent + 1).trimStart()}`)
      .join("\n");
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  return entries
    .map(([key, child]) => {
      if (child !== null && typeof child === "object" && !Array.isArray(child)) {
        return `${pad}${key}:\n${dumpValue(child, indent + 1)}`;
      }
      if (Array.isArray(child) && child.some((item) => typeof item === "object")) {
        return `${pad}${key}:\n${dumpValue(child, indent + 1)}`;
      }
      return `${pad}${key}: ${dumpValue(child, indent)}`;
    })
    .join("\n");
}

export function stringifyYaml(value: YamlMap): string {
  return `${dumpValue(value, 0)}\n`;
}

function parseScalar(raw: string): YamlValue {
  const text = raw.trim();
  if (text === "" || text === "null" || text === "~") return null;
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    try {
      return JSON.parse(text.startsWith("'") ? `"${text.slice(1, -1).replace(/"/g, '\\"')}"` : text);
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.startsWith("[") && text.endsWith("]")) {
    const inner = text.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowArray(inner).map((part) => parseScalar(part));
  }
  return text;
}

function splitFlowArray(inner: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (quote) {
      current += ch;
      if (ch === quote && inner[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ",") {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function parseYaml(source: string): YamlMap {
  const lines = source.replace(/\t/g, "  ").split(/\r?\n/);
  const root: YamlMap = {};
  const stack: Array<{ indent: number; container: YamlMap }> = [{ indent: -1, container: root }];

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trimStart().startsWith("#")) continue;
    const indent = rawLine.match(/^ */)?.[0].length ?? 0;
    const line = rawLine.trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1]!.indent) {
      stack.pop();
    }
    const current = stack[stack.length - 1]!.container;
    const colon = line.indexOf(":");
    if (colon === -1) {
      throw new Error(`Invalid YAML line: ${rawLine}`);
    }
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();
    if (rest === "") {
      const child: YamlMap = {};
      current[key] = child;
      stack.push({ indent, container: child });
    } else {
      current[key] = parseScalar(rest);
    }
  }
  return root;
}
