import type { BlockReason, PermissionProfile, SessionStatus } from "../core/types.js";

export interface AdapterTurnRequest {
  sessionId: string;
  nativeSessionId?: string | null;
  cwd: string;
  prompt: string;
  agent: string;
  model?: string | null;
  reasoningLevel?: string | null;
  permissionProfile?: string | null;
  timeoutMs?: number;
}

export interface AdapterEvent {
  role: "user" | "assistant" | "tool" | "system";
  kind:
    | "user_prompt"
    | "assistant_message"
    | "tool_call"
    | "tool_result"
    | "file_change"
    | "final_summary"
    | "permission_request"
    | "status";
  content: string;
  payload?: unknown;
}

export interface AdapterTurnResult {
  nativeSessionId?: string | null;
  assistantText: string;
  stderrText: string;
  exitCode: number | null;
  events: AdapterEvent[];
  touchedFiles: string[];
  artifacts: string[];
  pid?: number | null;
  canceled?: boolean;
  timedOut?: boolean;
  block?: BlockReason | null;
  statusHint?: SessionStatus;
}

export interface AgentAdapter {
  id: string;
  supports(agent: string): boolean;
  ensureAvailable(): Promise<void> | void;
  runTurn(request: AdapterTurnRequest): Promise<AdapterTurnResult>;
  cancel(session: { sessionId: string; nativeSessionId?: string | null; cwd: string; agent: string; pid?: number | null }): Promise<void>;
  close(session: { sessionId: string; nativeSessionId?: string | null; cwd: string; agent: string; pid?: number | null }): Promise<void>;
}

export function permissionToAcpxFlags(profile: string | null | undefined): string[] {
  const value = (profile ?? "workspace-write") as PermissionProfile | string;
  switch (value) {
    case "read-only":
      return ["--approve-reads", "--non-interactive-permissions", "fail"];
    case "full-auto":
      return ["--approve-all"];
    case "ask-on-risk":
    case "workspace-write":
    default:
      return ["--approve-reads", "--non-interactive-permissions", "fail"];
  }
}

export function acpxAgentName(agent: string): string {
  if (agent === "dsh") return "deepseek-harness";
  return agent;
}
