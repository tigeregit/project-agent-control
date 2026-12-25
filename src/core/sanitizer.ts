const SECRET_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: "openai", pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { name: "anthropic", pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: "aws", pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "github", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: "slack", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "bearer", pattern: /\bBearer\s+[A-Za-z0-9._\-+=\/]{12,}/gi },
  {
    name: "assignment",
    pattern:
      /\b(?:api[_-]?key|secret|token|password|passwd|authorization)\b\s*[:=]\s*['"]?[^\s'"]{8,}/gi,
  },
];

export function sanitizeSecrets(input: string): string {
  let out = input;
  for (const { pattern } of SECRET_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  return out;
}

export function truncateChars(input: string, maxChars: number): {
  text: string;
  truncated: boolean;
  nextCursor?: number;
} {
  if (maxChars <= 0 || input.length <= maxChars) {
    return { text: input, truncated: false };
  }
  return {
    text: `${input.slice(0, maxChars)}\n…[truncated ${input.length - maxChars} chars]`,
    truncated: true,
    nextCursor: maxChars,
  };
}

export function snippetAround(haystack: string, needle: string, radius = 120): string {
  const idx = haystack.toLowerCase().indexOf(needle.toLowerCase());
  if (idx < 0) {
    return haystack.slice(0, radius * 2);
  }
  const start = Math.max(0, idx - radius);
  const end = Math.min(haystack.length, idx + needle.length + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < haystack.length ? "…" : "";
  return `${prefix}${haystack.slice(start, end)}${suffix}`;
}
