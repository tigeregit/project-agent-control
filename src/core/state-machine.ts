import type { BlockReason, SessionStatus } from "./types.js";

const TRANSITIONS: Record<SessionStatus, SessionStatus[]> = {
  created: ["running", "canceled"],
  running: ["idle", "blocked_needs_input", "completed", "failed", "canceled"],
  idle: ["running", "completed", "canceled"],
  blocked_needs_input: ["running", "canceled", "failed"],
  completed: [],
  failed: ["running", "canceled"],
  canceled: [],
};

export function canTransition(from: SessionStatus, to: SessionStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: SessionStatus, to: SessionStatus): void {
  if (from === to) return;
  if (!canTransition(from, to)) {
    throw new Error(`Illegal session transition: ${from} -> ${to}`);
  }
}

export function isTerminal(status: SessionStatus): boolean {
  return status === "completed" || status === "canceled";
}

export function canSend(status: SessionStatus): boolean {
  return (
    status === "created" ||
    status === "idle" ||
    status === "failed" ||
    status === "blocked_needs_input"
  );
}

const NEEDS_DECISION_RE = /\[NEEDS_DECISION\]/i;
const PERMISSION_HINT_RE =
  /\b(permission requested|request(?:ing)? permission|approval required|PERMISSION_PROMPT_UNAVAILABLE|PERMISSION_DENIED)\b/i;

export function detectNeedsDecision(text: string): BlockReason | null {
  if (!NEEDS_DECISION_RE.test(text)) return null;
  const detail = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(0, 12)
    .join("\n")
    .slice(0, 1200);
  return {
    kind: "clarifying_question",
    detail: detail || "Agent requested a decision via [NEEDS_DECISION].",
  };
}

export function detectPermissionBlock(text: string, exitCode?: number | null): BlockReason | null {
  if (exitCode === 5 || PERMISSION_HINT_RE.test(text)) {
    return {
      kind: "permission_request",
      detail: text.slice(0, 1200) || "Permission request blocked the turn.",
    };
  }
  return null;
}

export function classifyTurnOutcome(input: {
  assistantText: string;
  stderrText?: string;
  exitCode?: number | null;
  canceled?: boolean;
  timedOut?: boolean;
}): { status: SessionStatus; block: BlockReason | null; summary: string } {
  const combined = `${input.assistantText}\n${input.stderrText ?? ""}`.trim();
  if (input.canceled) {
    return { status: "canceled", block: null, summary: combined.slice(0, 500) };
  }
  if (input.timedOut) {
    return {
      status: "failed",
      block: null,
      summary: "Turn timed out without a terminal event.",
    };
  }
  const decision = detectNeedsDecision(combined);
  if (decision) {
    return { status: "blocked_needs_input", block: decision, summary: decision.detail };
  }
  const permission = detectPermissionBlock(combined, input.exitCode);
  if (permission) {
    return { status: "blocked_needs_input", block: permission, summary: permission.detail };
  }
  if (input.exitCode && input.exitCode !== 0) {
    return {
      status: "failed",
      block: null,
      summary: combined.slice(0, 500) || `Adapter exited with code ${input.exitCode}`,
    };
  }
  return {
    status: "idle",
    block: null,
    summary: input.assistantText.trim().slice(0, 500) || "Turn completed.",
  };
}
