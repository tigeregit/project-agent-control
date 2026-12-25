import { commandExists, killProcessTree, runCommand } from "../core/process.js";
import type { AdapterEvent, AdapterTurnRequest, AdapterTurnResult, AgentAdapter } from "./base.js";

function modeForProfile(profile: string | null | undefined): string {
  switch (profile) {
    case "full-auto":
      return "yolo";
    case "read-only":
      return "plan";
    default:
      return "default";
  }
}

function parseZcodeJson(stdout: string): {
  assistantText: string;
  nativeSessionId?: string;
  events: AdapterEvent[];
} {
  const events: AdapterEvent[] = [];
  let nativeSessionId: string | undefined;
  const texts: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.sessionId === "string") nativeSessionId = parsed.sessionId;
      if (typeof parsed.session_id === "string") nativeSessionId = parsed.session_id;
      const text =
        (typeof parsed.text === "string" && parsed.text) ||
        (typeof parsed.message === "string" && parsed.message) ||
        (typeof parsed.content === "string" && parsed.content) ||
        "";
      if (text) texts.push(text);
      events.push({
        role: "assistant",
        kind: "status",
        content: trimmed.slice(0, 4000),
        payload: parsed,
      });
    } catch {
      texts.push(trimmed);
    }
  }
  const assistantText = texts.join("\n") || stdout;
  if (assistantText) {
    events.unshift({ role: "assistant", kind: "assistant_message", content: assistantText });
  }
  return { assistantText, nativeSessionId, events };
}

export class ZcodeCliAdapter implements AgentAdapter {
  id = "zcode-cli";

  supports(agent: string): boolean {
    return agent === "zcode";
  }

  ensureAvailable(): void {
    if (!commandExists("zcode")) {
      throw new Error("zcode is not installed or not on PATH.");
    }
  }

  async runTurn(request: AdapterTurnRequest): Promise<AdapterTurnResult> {
    this.ensureAvailable();
    const args = [
      "--prompt",
      request.prompt,
      "--cwd",
      request.cwd,
      "--mode",
      modeForProfile(request.permissionProfile),
      "--json",
    ];
    if (request.nativeSessionId) {
      args.push("--resume", request.nativeSessionId);
    }
    if (request.model) {
      args.push("--model", request.model);
    }
    const result = await runCommand("zcode", args, {
      cwd: request.cwd,
      timeoutMs: request.timeoutMs ?? 15 * 60_000,
    });
    const parsed = parseZcodeJson(result.stdout);
    return {
      nativeSessionId: parsed.nativeSessionId ?? request.nativeSessionId ?? null,
      assistantText: parsed.assistantText,
      stderrText: result.stderr,
      exitCode: result.exitCode,
      events: parsed.events,
      touchedFiles: [],
      artifacts: [],
      pid: result.pid,
      timedOut: result.timedOut,
    };
  }

  async cancel(session: { pid?: number | null }): Promise<void> {
    if (session.pid) await killProcessTree(session.pid);
  }

  async close(session: { pid?: number | null }): Promise<void> {
    if (session.pid) await killProcessTree(session.pid);
  }
}
