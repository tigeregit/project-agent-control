import { commandExists, killProcessTree, runCommand } from "../core/process.js";
import {
  acpxAgentName,
  permissionToAcpxFlags,
  type AdapterEvent,
  type AdapterTurnRequest,
  type AdapterTurnResult,
  type AgentAdapter,
} from "./base.js";

const ACPX_AGENTS = new Set([
  "codex",
  "claude",
  "qwen",
  "antigravity",
  "grok-build",
  "dsh",
  "deepseek-harness",
]);

function parseNdjson(stdout: string): { events: AdapterEvent[]; assistantText: string; nativeSessionId?: string } {
  const events: AdapterEvent[] = [];
  const chunks: string[] = [];
  let nativeSessionId: string | undefined;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      chunks.push(trimmed);
      continue;
    }
    const method = typeof parsed.method === "string" ? parsed.method : "";
    const params = (parsed.params ?? {}) as Record<string, unknown>;
    if (typeof params.sessionId === "string") nativeSessionId = params.sessionId;
    if (method === "session/update") {
      const update = (params.update ?? {}) as Record<string, unknown>;
      const kind = String(update.sessionUpdate ?? "");
      if (kind === "agent_message_chunk") {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = typeof content.text === "string" ? content.text : "";
        if (text) chunks.push(text);
      } else if (kind === "tool_call" || kind === "tool_call_update") {
        events.push({
          role: "tool",
          kind: kind === "tool_call" ? "tool_call" : "tool_result",
          content: JSON.stringify(update).slice(0, 4000),
          payload: update,
        });
      } else if (kind === "agent_thought_chunk") {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = typeof content.text === "string" ? content.text : "";
        if (text) {
          events.push({ role: "assistant", kind: "status", content: text });
        }
      }
    }
    if (method === "session/request_permission") {
      events.push({
        role: "system",
        kind: "permission_request",
        content: JSON.stringify(params).slice(0, 4000),
        payload: params,
      });
    }
    const result = parsed.result as Record<string, unknown> | undefined;
    if (result && typeof result.stopReason === "string") {
      events.push({
        role: "system",
        kind: "status",
        content: `stopReason=${result.stopReason}`,
        payload: result,
      });
    }
  }
  const assistantText = chunks.join("");
  if (assistantText) {
    events.unshift({
      role: "assistant",
      kind: "assistant_message",
      content: assistantText,
    });
  }
  return { events, assistantText, nativeSessionId };
}

export class AcpxAdapter implements AgentAdapter {
  id = "acpx";

  supports(agent: string): boolean {
    return ACPX_AGENTS.has(agent);
  }

  ensureAvailable(): void {
    if (!commandExists("acpx")) {
      throw new Error(
        "acpx is not installed or not on PATH. Install with `npm install -g acpx` (Node.js >= 22.13).",
      );
    }
  }

  async runTurn(request: AdapterTurnRequest): Promise<AdapterTurnResult> {
    this.ensureAvailable();
    const agent = acpxAgentName(request.agent);
    const sessionName = request.sessionId;
    await runCommand(
      "acpx",
      ["--cwd", request.cwd, "--format", "json", agent, "sessions", "ensure", "--name", sessionName],
      { cwd: request.cwd, timeoutMs: 60_000 },
    );

    const args = [
      "--cwd",
      request.cwd,
      "--format",
      "json",
      "--json-strict",
      ...permissionToAcpxFlags(request.permissionProfile),
    ];
    if (request.model) {
      args.push("--model", request.model);
    }
    if (request.timeoutMs) {
      args.push("--timeout", String(Math.max(1, Math.ceil(request.timeoutMs / 1000))));
    }
    args.push(agent, "-s", sessionName);
    if (request.reasoningLevel) {
      // Apply reasoning effort on a best-effort basis before prompting.
      await runCommand(
        "acpx",
        ["--cwd", request.cwd, agent, "set", "reasoning_effort", request.reasoningLevel, "-s", sessionName],
        { cwd: request.cwd, timeoutMs: 30_000 },
      );
    }
    args.push(request.prompt);

    const result = await runCommand("acpx", args, {
      cwd: request.cwd,
      timeoutMs: request.timeoutMs ?? 15 * 60_000,
    });
    const parsed = parseNdjson(result.stdout);
    return {
      nativeSessionId: parsed.nativeSessionId ?? request.nativeSessionId ?? sessionName,
      assistantText: parsed.assistantText || result.stdout,
      stderrText: result.stderr,
      exitCode: result.exitCode,
      events: parsed.events,
      touchedFiles: [],
      artifacts: [],
      pid: result.pid,
      timedOut: result.timedOut,
    };
  }

  async cancel(session: {
    sessionId: string;
    cwd: string;
    agent: string;
    pid?: number | null;
  }): Promise<void> {
    if (commandExists("acpx")) {
      await runCommand(
        "acpx",
        ["--cwd", session.cwd, acpxAgentName(session.agent), "cancel", "-s", session.sessionId],
        { cwd: session.cwd, timeoutMs: 20_000 },
      );
    }
    if (session.pid) await killProcessTree(session.pid);
  }

  async close(session: { sessionId: string; cwd: string; agent: string; pid?: number | null }): Promise<void> {
    if (commandExists("acpx")) {
      await runCommand(
        "acpx",
        [
          "--cwd",
          session.cwd,
          acpxAgentName(session.agent),
          "sessions",
          "close",
          session.sessionId,
        ],
        { cwd: session.cwd, timeoutMs: 20_000 },
      );
    }
    if (session.pid) await killProcessTree(session.pid);
  }
}
