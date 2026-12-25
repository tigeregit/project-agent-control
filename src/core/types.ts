export const SESSION_STATUSES = [
  "created",
  "running",
  "idle",
  "blocked_needs_input",
  "completed",
  "failed",
  "canceled",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const PROJECT_STATUSES = ["active", "archived", "missing", "deleted"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PERMISSION_PROFILES = [
  "read-only",
  "workspace-write",
  "full-auto",
  "ask-on-risk",
] as const;
export type PermissionProfile = (typeof PERMISSION_PROFILES)[number];

export const REASONING_LEVELS = ["low", "medium", "high", "xhigh"] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

export const AGENT_IDS = [
  "codex",
  "claude",
  "qwen",
  "antigravity",
  "grok-build",
  "dsh",
  "deepseek-harness",
  "zcode",
  "mock",
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export type AdapterId = "acpx" | "zcode-cli" | "mock";

export type BlockKind =
  | "permission_request"
  | "clarifying_question"
  | "auth_error"
  | "quota_exceeded";

export interface BlockReason {
  kind: BlockKind;
  detail: string;
  pending_request_id?: string;
}

export interface ProjectDefaults {
  agent?: string;
  model?: string;
  reasoning_level?: string;
  permission_profile?: string;
}

export interface ProjectRecord {
  project_id: string;
  slug: string;
  title: string;
  path: string;
  real_path: string;
  domain: string;
  status: ProjectStatus;
  tags: string[];
  defaults: ProjectDefaults;
  notes: string;
  previous_paths: string[];
  created_at: string;
  updated_at: string;
}

export interface SessionRecord {
  session_id: string;
  project_id: string;
  title: string;
  agent: string;
  adapter: AdapterId;
  model: string | null;
  reasoning_level: string | null;
  permission_profile: string | null;
  native_session_id: string | null;
  acpx_scope_key: string | null;
  parent_session_id: string | null;
  referenced_sessions: string[];
  status: SessionStatus;
  block_reason: BlockReason | null;
  summary: string | null;
  touched_files: string[];
  artifacts: string[];
  last_action: string | null;
  pid: number | null;
  run_id: string | null;
  created_at: string;
  last_active_at: string;
  deleted_at: string | null;
}

export type EventRole = "user" | "assistant" | "tool" | "system";
export type EventKind =
  | "user_prompt"
  | "assistant_message"
  | "tool_call"
  | "tool_result"
  | "file_change"
  | "final_summary"
  | "permission_request"
  | "status";

export interface SessionEvent {
  event_id: number;
  session_id: string;
  turn_index: number;
  role: EventRole;
  kind: EventKind;
  content: string;
  payload_json: string | null;
  created_at: string;
}

export interface ArtifactRecord {
  path: string;
  type: string;
  session_id: string;
  verified: boolean;
  updated_at: string;
}
